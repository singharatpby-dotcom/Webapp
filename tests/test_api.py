"""
tests/test_api.py
=================
ชุดทดสอบสำหรับ Pygame Event Quest Backend (pytest + fastapi.testclient)

หลักการ:
  - Mock การเรียก OpenTyphoon API และ Google Apps Script
    (ไม่มีการยิงเน็ตจริงระหว่างการทดสอบ)
  - ทดสอบทุก endpoint สำคัญตามข้อกำหนดใน PROMPT.txt
"""

from __future__ import annotations

import csv
import io
import os
import sys
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

# ให้ import main.py ได้เมื่อรัน pytest จาก root ของโปรเจกต์
BASE_DIR = Path(__file__).resolve().parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

import main  # noqa: E402

ANSWER_CODE = {lesson: main.read_answer(lesson) for lesson in range(1, 7)}


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

CSV_HEADER = [
    "user_id", "password", "name", "role", "pre_test_score", "post_test_score",
    "lesson_1", "lesson_2", "lesson_3", "lesson_4", "lesson_5", "lesson_6",
    "total_points", "badges_earned",
]


def _csv_line(values: list[str]) -> str:
    buffer = io.StringIO()
    csv.writer(buffer, lineterminator="").writerow(values)
    return buffer.getvalue()


def _student_row(student_id: str, password: str, name: str, lessons: tuple[int, ...]) -> str:
    lesson_cells = ["1" if number in lessons else "" for number in range(1, 7)]
    return _csv_line(
        [student_id, password, name, "student", "", ""]
        + lesson_cells
        + [str(len(lessons) * 20), ""]
    )


CSV_SAMPLE = "\n".join(
    [
        _csv_line(CSV_HEADER),
        _student_row("6601001", "pw1", "สมชาย ใจดี", (1, 2)),
        _student_row("6601002", "pw2", "เด็กหญิง ป., เด็กดี", (1, 2, 3)),
        _student_row("6601003", "pw3", "อนันต์ รักเรียน", ()),
    ]
) + "\n"


@pytest.fixture(autouse=True)
def _reset_state(monkeypatch):
    """รีเซ็ตสถานะระดับโมดูลก่อนทุกเทสต์ และตีค่าตั้งต้นที่ปลอดภัย"""
    monkeypatch.setattr(main.settings, "api_key", "test-key")
    monkeypatch.setattr(main.settings, "ai_model", "typhoon-test")
    monkeypatch.setattr(main.settings, "ai_base_url", "https://api.opentyphoon.ai/v1/chat/completions")
    monkeypatch.setattr(main.settings, "ai_json_mode", True)
    monkeypatch.setattr(main.settings, "admin_token", "secret-admin")
    monkeypatch.setattr(main.settings, "app_script_url", "https://example.invalid/exec")
    monkeypatch.setattr(main.settings, "rate_limit_per_minute", 1000)
    monkeypatch.setattr(main.settings, "login_rate_limit_per_minute", 1000)
    monkeypatch.setattr(main.settings, "session_secret", "unit-test-secret")
    monkeypatch.setattr(main.settings, "allowed_origins", "*")

    main.reset_rate_limit_state()
    main._SHEET_CACHE["data"] = None
    main._SHEET_CACHE["ts"] = 0.0
    main._STUDENT_LOCKS.clear()
    yield
    main.reset_rate_limit_state()
    main._SHEET_CACHE["data"] = None
    main._SHEET_CACHE["ts"] = 0.0
    main._STUDENT_LOCKS.clear()


@pytest.fixture
def client():
    with TestClient(main.app) as test_client:
        yield test_client


# ---------------------------------------------------------------------------
# Helpers: จำลองคำตอบจากบริการภายนอก
# ---------------------------------------------------------------------------


class FakeTyphoonResponse:
    def __init__(self, status_code: int, payload: dict | None = None, text: str = ""):
        self.status_code = status_code
        self._payload = payload or {}
        self.text = text
        self.headers = {"content-type": "application/json"}

    def json(self):
        return self._payload


def make_typhoon_content(content: str) -> dict:
    return {"choices": [{"message": {"content": content}}]}


@pytest.fixture
def mock_typhoon(monkeypatch):
    """ตั้งค่าคำตอบของ OpenTyphoon ที่จะถูกส่งกลับ (ครั้งแรก)"""
    holder = {"content": "", "status": 200}

    async def fake_call_typhoon(messages, *, request_id, **kwargs):  # noqa: ANN001
        if holder["status"] >= 400:
            raise main.HTTPException(status_code=502, detail="mock typhoon failure")
        return holder["content"]

    monkeypatch.setattr(main, "call_typhoon", fake_call_typhoon)
    return holder


@pytest.fixture
def mock_sheet(monkeypatch):
    """จำลอง CSV ที่ดึงมาจาก Google Apps Script"""

    async def fake_fetch_sheet_csv(request_id: str, force: bool = False) -> str:  # noqa: ANN001
        return CSV_SAMPLE

    monkeypatch.setattr(main, "fetch_sheet_csv", fake_fetch_sheet_csv)
    return CSV_SAMPLE


# ---------------------------------------------------------------------------
# 1. Health
# ---------------------------------------------------------------------------


def test_health_ok(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["ready"] is True
    assert body["lessons"] == 6
    assert "version" in body
    assert "rate_limit_per_minute" in body


# ---------------------------------------------------------------------------
# 2. /chat
# ---------------------------------------------------------------------------


def test_chat_ok(client, mock_typhoon):
    mock_typhoon["content"] = "ลองดูที่ pygame.event.get() ก่อนครับ แล้วค่อยตรวจ event.type"
    response = client.post("/chat", json={"message": "เริ่มจากตรงไหนดี", "current_lesson": 2})
    assert response.status_code == 200
    body = response.json()
    assert "pygame" in body["reply"]
    assert body["current_lesson"] == 2
    assert body["request_id"]


def test_chat_validation_empty_message(client):
    response = client.post("/chat", json={"message": ""})
    assert response.status_code == 422


def test_chat_validation_too_long(client):
    response = client.post("/chat", json={"message": "a" * 4001})
    assert response.status_code == 422


def test_chat_validation_bad_lesson(client):
    response = client.post("/chat", json={"message": "hi", "current_lesson": 9})
    assert response.status_code == 422


# ---------------------------------------------------------------------------
# 3. /grade-code
# ---------------------------------------------------------------------------


def test_grade_code_valid_json(client, mock_typhoon):
    mock_typhoon["content"] = (
        '{"isCorrect": true, "scorePercentage": 100, "summary": "ดีมาก", '
        '"feedback": "ใช้ set_mode และ set_caption ถูกต้อง", "hint": null}'
    )
    response = client.post("/grade-code", json={"lesson_number": 1, "student_code": ANSWER_CODE[1]})
    assert response.status_code == 200
    body = response.json()
    assert body["isCorrect"] is True
    assert body["scorePercentage"] == 100
    assert body["lesson_number"] == 1
    assert body["progress"] is None  # ไม่มี token => ไม่บันทึก XP


def test_grade_code_markdown_code_block(client, mock_typhoon):
    mock_typhoon["content"] = (
        "```json\n"
        '{"isCorrect": false, "scorePercentage": 40, "summary": "ยังขาดส่วนหนึ่ง", '
        '"feedback": "ควรเรียก pygame.event.get()", "hint": "ดูหัวข้อ Game Loop"}\n'
        "```"
    )
    response = client.post("/grade-code", json={"lesson_number": 2, "student_code": "while True: pass"})
    assert response.status_code == 200
    body = response.json()
    assert body["isCorrect"] is False
    assert body["scorePercentage"] == 17  # ผ่านเฉพาะเงื่อนไข "มี Game Loop"
    assert body["hint"] == "ดูหัวข้อ Game Loop"


def test_grade_code_out_of_spec_fallback(client, mock_typhoon):
    mock_typhoon["content"] = "นี้ไม่ใช่ JSON เลย ขอโทษด้วย"
    response = client.post("/grade-code", json={"lesson_number": 3, "student_code": "print('x')"})
    assert response.status_code == 200
    body = response.json()
    assert body["isCorrect"] is False
    assert body["scorePercentage"] == 0
    assert isinstance(body["summary"], str) and body["summary"]
    assert isinstance(body["feedback"], str) and body["feedback"]


def test_grade_code_validation(client):
    response = client.post("/grade-code", json={"lesson_number": 0, "student_code": "x"})
    assert response.status_code == 422


def test_grade_code_passed_awards_xp_with_token(client, mock_typhoon, mock_sheet, monkeypatch):
    async def fake_push_progress(session, completed, xp, level, request_id):  # noqa: ANN001
        return True, "mock pushed"

    monkeypatch.setattr(main, "push_progress", fake_push_progress)
    mock_typhoon["content"] = (
        '{"isCorrect": true, "scorePercentage": 95, "summary": "ผ่าน", '
        '"feedback": "ดี", "hint": null}'
    )

    token = main.create_session_token("6601001", "สมชาย ใจดี")
    response = client.post(
        "/grade-code",
        json={"lesson_number": 3, "student_code": ANSWER_CODE[3]},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["isCorrect"] is True
    assert body["progress"] is not None
    # 6601001 มี 1|2 อยู่แล้ว + บทที่ 3 => 3 บท = 60 XP
    assert body["progress"]["xp"] == 60
    assert body["progress"]["level"] == 4
    assert 3 in body["progress"]["completed_missions"]


# ---------------------------------------------------------------------------
# 4. /debug-error
# ---------------------------------------------------------------------------


def test_debug_error_returns_both_fields(client, mock_typhoon):
    mock_typhoon["content"] = '{"debug_advice": "ลืมเรียก pygame.init()", "hint": "เพิ่ม pygame.init() ก่อน"}'
    response = client.post(
        "/debug-error",
        json={"student_code": "import pygame\n", "error_traceback": "NameError: name 'pygame' is not defined"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["debug_advice"]
    assert body["hint"]
    assert body["request_id"]


def test_debug_error_fallback(client, mock_typhoon):
    mock_typhoon["content"] = "not-json at all"
    response = client.post("/debug-error", json={"student_code": "", "error_traceback": "SomeError"})
    assert response.status_code == 200
    body = response.json()
    assert body["debug_advice"]
    assert body["hint"]


def test_debug_error_requires_traceback(client):
    response = client.post("/debug-error", json={"student_code": "x", "error_traceback": ""})
    assert response.status_code == 422


# ---------------------------------------------------------------------------
# 5. /api/answers/{lesson_num}
# ---------------------------------------------------------------------------


def test_answers_404_without_token(client):
    response = client.get("/api/answers/1")
    assert response.status_code == 404


def test_answers_404_wrong_token(client):
    response = client.get("/api/answers/1", headers={"X-Admin-Token": "wrong"})
    assert response.status_code == 404


def test_answers_200_with_valid_token(client):
    response = client.get("/api/answers/1", headers={"X-Admin-Token": "secret-admin"})
    assert response.status_code == 200
    body = response.json()
    assert body["lesson_number"] == 1
    assert "pygame.init()" in body["code"]


def test_answers_disabled_when_no_admin_token(client, monkeypatch):
    monkeypatch.setattr(main.settings, "admin_token", "")
    response = client.get("/api/answers/1", headers={"X-Admin-Token": "anything"})
    assert response.status_code == 404


def test_answers_404_out_of_range(client):
    response = client.get("/api/answers/7", headers={"X-Admin-Token": "secret-admin"})
    assert response.status_code == 404


# ---------------------------------------------------------------------------
# 6. /api/login
# ---------------------------------------------------------------------------


def test_login_success_skips_header(client, mock_sheet):
    response = client.post("/api/login", json={"student_id": "6601001", "password": "pw1"})
    assert response.status_code == 200
    body = response.json()
    assert body["student_id"] == "6601001"
    assert body["student_name"] == "สมชาย ใจดี"
    assert body["xp"] == 40  # lesson_1 + lesson_2 → 2 × 20
    assert body["level"] == 3  # floor(40/20)+1
    assert body["token"]

    # token ต้องตรวจสอบได้
    payload = main.verify_session_token(body["token"])
    assert payload["sid"] == "6601001"


def test_login_handles_quoted_comma_name(client, mock_sheet):
    response = client.post("/api/login", json={"student_id": "6601002", "password": "pw2"})
    assert response.status_code == 200
    body = response.json()
    assert body["student_name"] == "เด็กหญิง ป., เด็กดี"
    assert body["xp"] == 60


def test_login_not_found(client, mock_sheet):
    response = client.post("/api/login", json={"student_id": "9999999", "password": "pw1"})
    assert response.status_code == 404
    assert "detail" in response.json()


def test_login_wrong_password_returns_401(client, mock_sheet):
    response = client.post("/api/login", json={"student_id": "6601001", "password": "wrong"})
    assert response.status_code == 401
    assert "รหัสผ่าน" in response.json()["detail"]


def test_login_requires_password(client, mock_sheet):
    response = client.post("/api/login", json={"student_id": "6601001"})
    assert response.status_code == 422


def test_login_does_not_leak_other_students(client, mock_sheet):
    response = client.post("/api/login", json={"student_id": "0000000", "password": "pw1"})
    assert response.status_code == 404
    text = response.text
    assert "6601001" not in text
    assert "สมชาย" not in text


def test_login_requires_student_id(client):
    response = client.post("/api/login", json={"student_id": "", "password": "pw1"})
    assert response.status_code == 422


# ---------------------------------------------------------------------------
# 7. /api/leaderboard
# ---------------------------------------------------------------------------


def test_leaderboard_sorted_and_minimal(client, mock_sheet):
    response = client.get("/api/leaderboard")
    assert response.status_code == 200
    board = response.json()
    assert isinstance(board, list)
    assert len(board) == 3

    xps = [row["xp"] for row in board]
    assert xps == sorted(xps, reverse=True)
    assert board[0]["xp"] == 60
    assert board[0]["rank"] == 1
    assert board[0]["level"] == 4

    for row in board:
        assert set(row.keys()) == {"rank", "name", "level", "xp"}
        assert "student_id" not in row
        assert "6601002" not in response.text


def test_leaderboard_handles_quoted_comma(client, mock_sheet):
    response = client.get("/api/leaderboard")
    board = response.json()
    names = [row["name"] for row in board]
    assert "เด็กหญิง ป., เด็กดี" in names


def test_parse_students_unit():
    rows = main.parse_students(CSV_SAMPLE)
    assert len(rows) == 3
    assert rows[0]["student_id"] == "6601001"
    assert rows[0]["password"] == "pw1"
    assert rows[0]["xp"] == 40
    assert rows[0]["completed"] == [1, 2]
    assert rows[1]["student_name"] == "เด็กหญิง ป., เด็กดี"
    assert rows[1]["xp"] == 60
    assert rows[2]["xp"] == 0
    assert rows[2]["completed"] == []


def test_parse_students_headerless_old_schema():
    rows = main.parse_students("68-020428-001,68-020428-001,0\n")
    assert len(rows) == 1
    assert rows[0]["student_id"] == "68-020428-001"
    assert rows[0]["password"] == ""
    assert rows[0]["xp"] == 0


def test_grade_locally_ignores_comments():
    code = "# pygame.init()\n# pygame.display.set_mode((640, 480))\n# pygame.display.set_caption('x')\n# pygame.quit()\nprint('x')\n"
    result = main.grade_locally(1, code)
    assert result["isCorrect"] is False
    assert result["scorePercentage"] == 0


def test_grade_locally_accepts_reference_answers():
    for lesson in range(1, 7):
        result = main.grade_locally(lesson, main.read_answer(lesson))
        assert result["isCorrect"] is True, lesson
        assert result["scorePercentage"] == 100, lesson


# ---------------------------------------------------------------------------
# 8. Rate limit + CORS
# ---------------------------------------------------------------------------


def test_rate_limit_returns_429_with_cors(monkeypatch):
    monkeypatch.setattr(main.settings, "login_rate_limit_per_minute", 2)
    main.reset_rate_limit_state()

    with TestClient(main.app) as client:
        first = client.get("/api/health")
        assert first.status_code == 200

        codes = []
        for _ in range(3):
            resp = client.post(
                "/api/login",
                json={"student_id": "6601001", "password": "pw1"},
                headers={"X-Forwarded-For": "203.0.113.9", "Origin": "https://example.com"},
            )
            codes.append(resp.status_code)

        # คำขอที่ 3 (เกิน limit 2) ต้องได้ 429
        assert codes[-1] == 429
        limited = client.post(
            "/api/login",
            json={"student_id": "6601001", "password": "pw1"},
            headers={"X-Forwarded-For": "203.0.113.9", "Origin": "https://example.com"},
        )
        assert limited.status_code == 429
        # CORS header ต้องมีอยู่แม้ response เป็น 429
        assert limited.headers.get("access-control-allow-origin") == "*"
        assert "Retry-After" in limited.headers


def test_login_quota_is_separate_from_ai(monkeypatch, mock_typhoon):
    """ห้องเรียนที่ใช้อินเทอร์เน็ตตัวเดียวกันต้องไม่ถูกโควต้า /chat มาบีบการล็อกอิน"""
    monkeypatch.setattr(main.settings, "login_rate_limit_per_minute", 1)
    main.reset_rate_limit_state()
    mock_typhoon["content"] = "สวัสดีครับ"

    with TestClient(main.app) as c:
        headers = {"X-Forwarded-For": "198.51.100.7"}
        payload = {"student_id": "6601001", "password": "pw1"}
        first = c.post("/api/login", json=payload, headers=headers)
        assert first.status_code != 429
        assert first.headers.get("X-RateLimit-Limit") == "1"

        second = c.post("/api/login", json=payload, headers=headers)
        assert second.status_code == 429
        assert second.headers.get("Retry-After")

        # IP เดียวกันแต่คนละ endpoint → ยังใช้ /chat ได้ (โควต้าแยกกัน)
        chat = c.post("/chat", json={"message": "สวัสดี"}, headers=headers)
        assert chat.status_code == 200
        assert chat.headers.get("X-RateLimit-Limit") == "1000"


# ---------------------------------------------------------------------------
# 9. /api/progress
# ---------------------------------------------------------------------------


def test_progress_requires_token(client):
    response = client.post("/api/progress", json={"completed_missions": [1, 2]})
    assert response.status_code == 401


def test_progress_rejects_bad_token(client):
    response = client.post(
        "/api/progress",
        json={"completed_missions": [1]},
        headers={"Authorization": "Bearer invalid.token"},
    )
    assert response.status_code == 401


def test_progress_success(client, monkeypatch):
    async def fake_push_progress(session, completed, xp, level, request_id):  # noqa: ANN001
        return True, "ok"

    async def fake_load_completed(sid, request_id):  # noqa: ANN001
        return []

    monkeypatch.setattr(main, "push_progress", fake_push_progress)
    monkeypatch.setattr(main, "_load_completed", fake_load_completed)
    token = main.create_session_token("6601001", "สมชาย ใจดี")
    response = client.post(
        "/api/progress",
        json={"completed_missions": [1, 2, 3, 3, 9]},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["completed_missions"] == [1, 2, 3]
    assert body["xp"] == 60
    assert body["level"] == 4
    assert body["synced"] is True


def test_progress_never_regresses(client, monkeypatch):
    pushed: list[list[int]] = []

    async def fake_push_progress(session, completed, xp, level, request_id):  # noqa: ANN001
        pushed.append(list(completed))
        return True, "ok"

    async def fake_load_completed(sid, request_id):  # noqa: ANN001
        return [1, 2, 3]

    monkeypatch.setattr(main, "push_progress", fake_push_progress)
    monkeypatch.setattr(main, "_load_completed", fake_load_completed)
    token = main.create_session_token("6601001", "สมชาย ใจดี")
    response = client.post(
        "/api/progress",
        json={"completed_missions": [1]},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["completed_missions"] == [1, 2, 3]
    assert body["xp"] == 60
    assert pushed == [[1, 2, 3]]


def test_concurrent_progress_same_student_does_not_lose_lessons(monkeypatch):
    """สองแท็บส่งคนละบทพร้อมกัน → ต้องรวม ไม่ใช่เขียนทับกัน"""
    state = {"completed": [], "active": 0, "max_active": 0, "snapshots": []}

    async def fake_load(sid, request_id):  # noqa: ANN001
        state["active"] += 1
        state["max_active"] = max(state["max_active"], state["active"])
        await main.asyncio.sleep(0.01)
        state["snapshots"].append(list(state["completed"]))
        state["active"] -= 1
        return list(state["completed"])

    async def fake_push(session, completed, xp, level, request_id):  # noqa: ANN001
        await main.asyncio.sleep(0.01)
        state["completed"] = list(completed)
        return True, "ok"

    monkeypatch.setattr(main, "_load_completed", fake_load)
    monkeypatch.setattr(main, "push_progress", fake_push)

    async def run():
        token = main.create_session_token("6601001", "สมชาย ใจดี")
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as api:
            return await main.asyncio.gather(*(
                api.post(
                    "/api/progress",
                    json={"completed_missions": [lesson]},
                    headers={"Authorization": "Bearer " + token},
                )
                for lesson in (1, 2)
            ))

    responses = main.asyncio.run(run())
    assert [r.status_code for r in responses] == [200, 200]
    assert state["max_active"] == 1  # ไม่มีสองคำขออ่าน/เขียนพร้อมกัน
    assert state["completed"] == [1, 2]
    assert sorted(state["snapshots"]) == [[], [1]]  # รอบที่สองเห็นของรอบแรก


def test_concurrent_grade_same_student_serialized(monkeypatch, mock_typhoon):
    """ส่งบท 4 และ 5 พร้อมกัน → XP ต้องไม่ถูกหดกลับจากการอ่านชีตเก่า"""
    mock_typhoon["content"] = "ok"
    state = {"completed": [], "active": 0, "max_active": 0}

    async def fake_fetch(request_id, force=False):  # noqa: ANN001
        state["active"] += 1
        state["max_active"] = max(state["max_active"], state["active"])
        await main.asyncio.sleep(0.01)
        completed = list(state["completed"])
        state["active"] -= 1
        return _csv_line(CSV_HEADER) + "\n" + _student_row(
            "6601001", "pw1", "สมชาย ใจดี", tuple(completed)
        ) + "\n"

    async def fake_push(session, completed, xp, level, request_id):  # noqa: ANN001
        await main.asyncio.sleep(0.01)
        state["completed"] = list(completed)
        return True, "ok"

    monkeypatch.setattr(main, "fetch_sheet_csv", fake_fetch)
    monkeypatch.setattr(main, "push_progress", fake_push)

    async def run():
        token = main.create_session_token("6601001", "สมชาย ใจดี")
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as api:
            return await main.asyncio.gather(*(
                api.post(
                    "/grade-code",
                    json={
                        "lesson_number": lesson,
                        "student_code": ANSWER_CODE[lesson],
                    },
                    headers={"Authorization": "Bearer " + token},
                )
                for lesson in (4, 5)
            ))

    responses = main.asyncio.run(run())
    assert [r.status_code for r in responses] == [200, 200]
    assert state["max_active"] == 1
    assert state["completed"] == [4, 5]
    # คนแรกจบก่อน (20 XP), คนที่สองเห็นของคนแรก (40 XP) — ไม่มีใครหดคะแนน
    assert sorted(r.json().get("progress", {}).get("xp") for r in responses) == [20, 40]


def test_progress_read_requires_token(client):
    assert client.get("/api/progress").status_code == 401


def test_progress_read_returns_sheet_state(client, monkeypatch):
    async def fake_fetch(request_id, force=False):  # noqa: ANN001
        return CSV_SAMPLE

    monkeypatch.setattr(main, "fetch_sheet_csv", fake_fetch)
    token = main.create_session_token("6601001", "สมชาย ใจดี")
    response = client.get("/api/progress", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 200
    body = response.json()
    assert body["student_id"] == "6601001"
    assert body["completed_missions"] == [1, 2]
    assert body["xp"] == 40
    assert body["level"] == 3


def test_progress_read_unknown_student_404(client, monkeypatch):
    async def fake_fetch(request_id, force=False):  # noqa: ANN001
        return CSV_SAMPLE

    monkeypatch.setattr(main, "fetch_sheet_csv", fake_fetch)
    token = main.create_session_token("9999999", "ไม่มีจริง")
    response = client.get("/api/progress", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 404


# ---------------------------------------------------------------------------
# 10. Helper unit tests
# ---------------------------------------------------------------------------


def test_level_for_xp_formula():
    assert main.level_for_xp(0) == 1
    assert main.level_for_xp(19) == 1
    assert main.level_for_xp(20) == 2
    assert main.level_for_xp(60) == 4
    assert main.level_for_xp(120) == 7


def test_extract_json_object_variants():
    assert main.extract_json_object('{"a": 1}') == {"a": 1}
    assert main.extract_json_object('```json\n{"b": 2}\n```') == {"b": 2}
    assert main.extract_json_object('prefix {"c": 3} suffix') == {"c": 3}
    assert main.extract_json_object("no json here") is None


def test_session_token_roundtrip_and_expiry():
    token = main.create_session_token("6601001", "ทดสอบ", ttl=1)
    payload = main.verify_session_token(token)
    assert payload["sid"] == "6601001"

    expired = main.create_session_token("6601001", "ทดสอบ", ttl=-10)
    with pytest.raises(main.HTTPException):
        main.verify_session_token(expired)


def test_session_secret_signature_is_enforced(monkeypatch):
    token = main.create_session_token("6601001", "ทดสอบ")
    monkeypatch.setattr(main.settings, "session_secret", "different-secret")
    with pytest.raises(main.HTTPException):
        main.verify_session_token(token)


def test_client_ip_uses_first_forwarded():
    scope = {
        "type": "http",
        "headers": [(b"x-forwarded-for", b"198.51.100.7, 10.0.0.1")],
        "client": ("10.0.0.1", 12345),
        "method": "GET",
        "path": "/",
    }
    request = main.Request(scope)
    assert main.client_ip(request) == "198.51.100.7"


def test_chat_quota_counts_each_logged_in_student(monkeypatch, mock_typhoon):
    """โควต้า /chat ต้องแยกตามนักเรียน ไม่ใช่ตาม IP (ทั้งห้องใช้เน็ตเดียวกันได้)"""
    monkeypatch.setattr(main.settings, "rate_limit_per_minute", 1)
    main.reset_rate_limit_state()
    mock_typhoon["content"] = "สวัสดีครับ"

    with TestClient(main.app) as c:
        shared_ip = {"X-Forwarded-For": "203.0.113.50"}
        token_a = main.create_session_token("6601001", "สมชาย ใจดี")
        token_b = main.create_session_token("6601002", "เด็กหญิง ป.")

        def chat(token):
            headers = dict(shared_ip)
            headers["Authorization"] = "Bearer " + token
            return c.post("/chat", json={"message": "สวัสดี"}, headers=headers)

        assert chat(token_a).status_code == 200
        assert chat(token_a).status_code == 429  # คนเดิมเกินโควต้าตัวเอง
        assert chat(token_b).status_code == 200  # คนอื่นยังใช้ได้แม้ IP เดียวกัน


def test_rate_limit_sweep_clears_expired():
    main.reset_rate_limit_state()
    main._RATE_BUCKETS["1.1.1.1"] = [time.monotonic() - 120]
    main._RATE_BUCKETS["2.2.2.2"] = [time.monotonic()]
    main.rate_limit_sweep()
    assert "1.1.1.1" not in main._RATE_BUCKETS
    assert "2.2.2.2" in main._RATE_BUCKETS


# ---------------------------------------------------------------------------
# 11. Assets / static routes
# ---------------------------------------------------------------------------


def test_static_routes_serve_pages(client):
    for path in ["/", "/Home.html", "/Login.html", "/Game.html", "/pyodide-worker.js"]:
        response = client.get(path)
        assert response.status_code == 200, path


def test_answer_files_exist_and_compile():
    for lesson in range(1, 7):
        path = BASE_DIR / "ans" / f"answer_lesson_{lesson}.py"
        assert path.is_file(), f"missing {path}"
        compile(path.read_text(encoding="utf-8"), str(path), "exec")


def test_no_secrets_leaked_in_frontend():
    for name in ["Home.html", "Login.html", "Game.html"]:
        content = (BASE_DIR / name).read_text(encoding="utf-8")
        assert "APP_SCRIPT_URL" not in content, name
        assert "API_KEY" not in content, name
        # escapeHtml ต้องประกาศครั้งเดียวต่อไฟล์
        assert content.count("function escapeHtml") <= 1, name


# ---------------------------------------------------------------------------
# 12. Multi-provider AI configuration (OpenAI-compatible)
# ---------------------------------------------------------------------------


def test_normalize_chat_url_accepts_base_and_full():
    assert main._normalize_chat_url("https://api.deepseek.com/v1") == "https://api.deepseek.com/v1/chat/completions"
    assert main._normalize_chat_url("https://api.deepseek.com/v1/") == "https://api.deepseek.com/v1/chat/completions"
    assert main._normalize_chat_url("https://x.test/v1/chat/completions") == "https://x.test/v1/chat/completions"
    assert main._normalize_chat_url("") == main.DEFAULT_AI_BASE_URL


def test_load_settings_reads_ai_vars(monkeypatch):
    monkeypatch.setenv("AI_MODEL", "deepseek-v4.1-flash")
    monkeypatch.setenv("AI_BASE_URL", "https://api.maxplus.test/v1")
    monkeypatch.setenv("AI_JSON_MODE", "false")
    monkeypatch.setenv("API_KEY", "key-123")
    loaded = main.load_settings()
    assert loaded.ai_model == "deepseek-v4.1-flash"
    assert loaded.ai_base_url == "https://api.maxplus.test/v1/chat/completions"
    assert loaded.ai_json_mode is False
    assert loaded.api_key == "key-123"


def test_load_settings_keeps_legacy_typhoon_vars(monkeypatch):
    monkeypatch.delenv("AI_MODEL", raising=False)
    monkeypatch.delenv("AI_BASE_URL", raising=False)
    monkeypatch.setenv("TYPHOON_MODEL", "typhoon-legacy")
    loaded = main.load_settings()
    assert loaded.ai_model == "typhoon-legacy"


class _FakeResponse:
    def __init__(self, status_code: int, payload: dict | None = None, text: str = ""):
        self.status_code = status_code
        self._payload = payload or {}
        self.text = text or ""
        self.headers = {"content-type": "application/json"}

    def json(self):
        return self._payload


class _FakeClient:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls: list[dict] = []

    async def post(self, url, json=None, headers=None, timeout=None):  # noqa: A002
        self.calls.append({"url": url, "json": dict(json or {})})
        return self.responses.pop(0)


def test_call_typhoon_uses_configured_endpoint(monkeypatch):
    main._JSON_MODE_REJECTED = False
    monkeypatch.setattr(main.settings, "ai_base_url", "https://api.deepseek.com/v1/chat/completions")
    monkeypatch.setattr(main.settings, "ai_model", "deepseek-chat")

    fake = _FakeClient([_FakeResponse(200, {"choices": [{"message": {"content": "ok"}}]})])
    monkeypatch.setattr(main, "get_http_client", lambda: fake)

    result = main.asyncio.run(
        main.call_typhoon([{"role": "user", "content": "hi"}], request_id="rid", json_mode=False)
    )
    assert result == "ok"
    assert fake.calls[0]["url"] == "https://api.deepseek.com/v1/chat/completions"
    assert fake.calls[0]["json"]["model"] == "deepseek-chat"
    assert "response_format" not in fake.calls[0]["json"]


def test_call_typhoon_falls_back_when_json_mode_unsupported(monkeypatch):
    main._JSON_MODE_REJECTED = False
    monkeypatch.setattr(main.settings, "ai_json_mode", True)

    rejected = _FakeResponse(400, text='{"error": "response_format is not supported"}')
    ok = _FakeResponse(200, {"choices": [{"message": {"content": '{"isCorrect": true}'}}]})
    fake = _FakeClient([rejected, ok])
    monkeypatch.setattr(main, "get_http_client", lambda: fake)

    try:
        result = main.asyncio.run(
            main.call_typhoon([{"role": "user", "content": "hi"}], request_id="rid", json_mode=True)
        )
    finally:
        main._JSON_MODE_REJECTED = False

    assert result == '{"isCorrect": true}'
    assert fake.calls[0]["json"].get("response_format") == {"type": "json_object"}
    assert "response_format" not in fake.calls[1]["json"]


def test_health_exposes_ai_model_not_key(monkeypatch, client):
    monkeypatch.setattr(main.settings, "ai_model", "deepseek-v4.1-flash")
    monkeypatch.setattr(main.settings, "ai_base_url", "https://api.maxplus.test/v1/chat/completions")
    monkeypatch.setattr(main.settings, "api_key", "super-secret-key")

    body = client.get("/api/health").json()
    assert body["ai_model"] == "deepseek-v4.1-flash"
    assert body["ai_endpoint_host"] == "api.maxplus.test"
    assert "super-secret-key" not in str(body)


# ---------------------------------------------------------------------------
# Profile: ตั้งชื่อเล่น (/api/profile/nickname) & เปลี่ยนรหัสผ่าน (/api/profile/password)
# ---------------------------------------------------------------------------


def test_update_nickname_requires_auth(client):
    res = client.post("/api/profile/nickname", json={"nickname": "น้องบูม"})
    assert res.status_code == 401


def test_update_nickname_rejects_formula_injection(client):
    token = main.create_session_token("6601001", "สมชาย ใจดี")
    for bad in ("=HYPERLINK(\"http://evil\")", "+1234", "-cmd", "@SUM(1,2)"):
        res = client.post(
            "/api/profile/nickname",
            json={"nickname": bad},
            headers={"Authorization": f"Bearer {token}"},
        )
        assert res.status_code == 400


def test_update_nickname_success_and_leaderboard_uses_nickname(monkeypatch, client):
    posted = []

    async def fake_fetch(request_id: str, force: bool = False) -> str:
        if posted:
            header = CSV_HEADER + ["nickname"]
            rows = [
                _csv_line(header),
                _csv_line(["6601001", "pw1", "สมชาย ใจดี", "student", "", "", "1", "1", "", "", "", "", "40", "", "น้องบูม"]),
            ]
            return "\n".join(rows) + "\n"
        return CSV_SAMPLE

    async def fake_push(body: dict, request_id: str, action_label: str):
        posted.append((action_label, body))
        return True, "บันทึกข้อมูลลงระบบเรียบร้อยแล้ว"

    monkeypatch.setattr(main, "fetch_sheet_csv", fake_fetch)
    monkeypatch.setattr(main, "push_sheet_action", fake_push)

    token = main.create_session_token("6601001", "สมชาย ใจดี")
    res = client.post(
        "/api/profile/nickname",
        json={"nickname": "น้องบูม"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert res.status_code == 200
    assert res.headers.get("cache-control") == "no-store"
    data = res.json()
    assert data["nickname"] == "น้องบูม"
    assert data["display_name"] == "น้องบูม"
    assert data["student_name"] == "สมชาย ใจดี"
    assert data["synced"] is True
    assert posted[0][1] == {"action": "update_nickname", "student_id": "6601001", "nickname": "น้องบูม"}

    board = client.get("/api/leaderboard").json()
    assert board[0]["name"] == "น้องบูม"


def test_change_password_wrong_current_returns_401(monkeypatch, client):
    async def fake_fetch(request_id: str, force: bool = False) -> str:
        return CSV_SAMPLE

    monkeypatch.setattr(main, "fetch_sheet_csv", fake_fetch)
    token = main.create_session_token("6601001", "สมชาย ใจดี")
    res = client.post(
        "/api/profile/password",
        json={"current_password": "wrong-pw", "new_password": "newpass123"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert res.status_code == 401


def test_change_password_rejects_same_or_formula_prefix(client):
    token = main.create_session_token("6601001", "สมชาย ใจดี")
    same = client.post(
        "/api/profile/password",
        json={"current_password": "abcd", "new_password": "abcd"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert same.status_code == 400

    formula = client.post(
        "/api/profile/password",
        json={"current_password": "pw1", "new_password": "=12345"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert formula.status_code == 400


def test_change_password_success_rotates_token(monkeypatch, client):
    posted = []

    async def fake_fetch(request_id: str, force: bool = False) -> str:
        return CSV_SAMPLE

    async def fake_push(body: dict, request_id: str, action_label: str):
        posted.append((action_label, body))
        return True, "บันทึกข้อมูลลงระบบเรียบร้อยแล้ว"

    monkeypatch.setattr(main, "fetch_sheet_csv", fake_fetch)
    monkeypatch.setattr(main, "push_sheet_action", fake_push)

    token = main.create_session_token("6601001", "สมชาย ใจดี")
    res = client.post(
        "/api/profile/password",
        json={"current_password": "pw1", "new_password": "myNewPassword99"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert res.status_code == 200
    assert res.headers.get("cache-control") == "no-store"
    data = res.json()
    assert data["ok"] is True
    assert data["synced"] is True
    assert data["token"]
    assert posted[0][1] == {
        "action": "change_password",
        "student_id": "6601001",
        "new_password": "myNewPassword99",
    }


