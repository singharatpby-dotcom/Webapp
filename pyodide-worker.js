/**
 * pyodide-worker.js
 * =====================================================================
 * Web Worker ที่รันโค้ด Python ของนักเรียนด้วย Pygame จำลอง (MockPygame)
 * อย่างปลอดภัย ภายใน isolate ของ Worker (ไม่แตะ DOM ของหน้าเว็บโดยตรง)
 *
 * กลไกกัน Infinite Loop:
 *   - ฝั่ง Game.html ตั้ง setTimeout 4 วินาที ถ้ายังไม่ได้ผลลัพธ์ให้ terminate()
 *     Worker แล้วสร้างใหม่ทันที (วิธีเดียวที่หยุด synchronous Python ได้จริง)
 *   - Python จะต้องเรียก pg.loop_end() หลังจบ Game Loop เพื่อส่งสัญญาณว่าจบแล้ว
 *     มิฉะนั้น worker จะถูก terminate ตาม timeout
 */

const PYODIDE_VERSION = "0.26.4";
const PYODIDE_BASE = "https://cdn.jsdelivr.net/pyodide/v" + PYODIDE_VERSION + "/full/";

let pyodide = null;
let stdoutBuffer = [];
let stderrBuffer = [];
let eventQueue = [];
let studentGlobals = null;

// กำหนดโหมดเหตุการณ์ต่อบทเรียน (สอดคล้องกับเนื้อหา 6 บทใน ans/)
const EVENT_SCENARIOS = {
  1: [
    { type: "QUIT" },
  ],
  2: [
    { type: "KEYDOWN", key: "K_LEFT" },
    { type: "KEYDOWN", key: "K_SPACE" },
    { type: "QUIT" },
  ],
  3: [
    { type: "KEYDOWN", key: "K_LEFT" },
    { type: "KEYDOWN", key: "K_RIGHT" },
    { type: "KEYUP", key: "K_SPACE" },
    { type: "QUIT" },
  ],
  4: [
    { type: "MOUSEBUTTONDOWN", button: 1, pos: [120, 200] },
    { type: "MOUSEBUTTONUP", button: 1, pos: [120, 200] },
    { type: "MOUSEMOTION", pos: [240, 300] },
    { type: "QUIT" },
  ],
  5: [
    { type: "MOUSEBUTTONDOWN", button: 1, pos: [320, 240] },
    { type: "MOUSEBUTTONDOWN", button: 3, pos: [110, 210] },
    { type: "QUIT" },
  ],
  6: [
    { type: "KEYDOWN", key: "K_SPACE" },
    { type: "KEYDOWN", key: "K_ESCAPE" },
    { type: "KEYDOWN", key: "K_SPACE" },
    { type: "KEYDOWN", key: "K_ESCAPE" },
    { type: "KEYDOWN", key: "K_SPACE" },
    { type: "QUIT" },
  ],
};

// โหลด Pyodide แบบ lazy (โหลดครั้งเดียวต่อ worker)
async function ensurePyodide() {
  if (pyodide) return pyodide;
  self.postMessage({ type: "status", message: "กำลังโหลด Python engine..." });
  try {
    importScripts(PYODIDE_BASE + "pyodide.js");
    // eslint-disable-next-line no-undef
    pyodide = await loadPyodide({ indexURL: PYODIDE_BASE });
    self.postMessage({ type: "status", message: "Python engine พร้อมแล้ว กำลังรันโค้ด..." });
    self.postMessage({ type: "engine-ready" });
    return pyodide;
  } catch (err) {
    throw new Error("โหลด Pyodide ไม่สำเร็จ: " + (err && err.message ? err.message : String(err)));
  }
}

// ติดตั้ง mock pygame ลงใน interpreter ทุกครั้งก่อนรัน (แยก state ต่อการรัน)
const INSTALL_MOCK_PYGAME = `
import sys, types, builtins
from types import SimpleNamespace

# ---------- event type constants ----------
QUIT = 256
KEYDOWN = 768
KEYUP = 769
MOUSEBUTTONDOWN = 1025
MOUSEBUTTONUP = 1026
MOUSEMOTION = 1024

# ---------- key constants ----------
K_LEFT = 276
K_RIGHT = 275
K_UP = 273
K_DOWN = 274
K_SPACE = 32
K_ESCAPE = 27

_STATE = {
    "running": False,
    "caption": "",
    "size": (640, 480),
    "queue": [],
    "events_log": [],
    "frames": 0,
    "mouse_pos": (100, 100),
    "keys_down": set(),
    "finished": False,
}

class _Event:
    def __init__(self, etype, **kwargs):
        self.type = etype
        self.key = kwargs.get("key", 0)
        self.button = kwargs.get("button", 0)
        self.pos = kwargs.get("pos", (0, 0))
        self._apply = True

    def _apply_state(self):
        """อัปเดตสถานะปุ่ม/เมาส์เมื่อเหตุการณ์ถูกดึงออกจากคิว (เหมือน pygame จริง)"""
        if not getattr(self, "_apply", False):
            return
        self._apply = False
        if self.type == KEYDOWN:
            _STATE["keys_down"].add(self.key)
        elif self.type == KEYUP:
            _STATE["keys_down"].discard(self.key)
        if self.type in (MOUSEBUTTONDOWN, MOUSEBUTTONUP, MOUSEMOTION):
            _STATE["mouse_pos"] = tuple(self.pos)
    def __repr__(self):
        names = {
            QUIT: "QUIT", KEYDOWN: "KEYDOWN", KEYUP: "KEYUP",
            MOUSEBUTTONDOWN: "MOUSEBUTTONDOWN", MOUSEBUTTONUP: "MOUSEBUTTONUP",
            MOUSEMOTION: "MOUSEMOTION",
        }
        base = names.get(self.type, str(self.type))
        extra = []
        if self.type in (KEYDOWN, KEYUP):
            extra.append("key=" + str(self.key))
        if self.type in (MOUSEBUTTONDOWN, MOUSEBUTTONUP):
            extra.append("button=" + str(self.button))
        if self.type in (MOUSEBUTTONDOWN, MOUSEBUTTONUP, MOUSEMOTION):
            extra.append("pos=" + str(self.pos))
        return "<Event " + base + ((" " + ", ".join(extra)) if extra else "") + ">"

def init():
    _STATE["running"] = True
    _STATE["finished"] = False
    print("pygame initialized")

def quit():
    _STATE["running"] = False
    print("pygame quit")

def event_get():
    """คืนคิวเหตุการณ์ทั้งหมดแบบ FIFO แล้วล้างคิว (เหมือน pygame.event.get จริง)"""
    events = list(_STATE["queue"])
    _STATE["queue"] = []
    for e in events:
        e._apply_state()
    _STATE["events_log"].extend(events)
    return events

def event_post(scenario_events):
    """internal: เติมเหตุการณ์จาก scenario ลงคิว (แปลงชื่อ type เป็นค่าคงที่จริง)"""
    type_map = {
        "QUIT": QUIT, "KEYDOWN": KEYDOWN, "KEYUP": KEYUP,
        "MOUSEBUTTONDOWN": MOUSEBUTTONDOWN, "MOUSEBUTTONUP": MOUSEBUTTONUP,
        "MOUSEMOTION": MOUSEMOTION,
    }
    key_map = {
        "K_LEFT": K_LEFT, "K_RIGHT": K_RIGHT, "K_UP": K_UP, "K_DOWN": K_DOWN,
        "K_SPACE": K_SPACE, "K_ESCAPE": K_ESCAPE,
    }
    for item in scenario_events:
        raw_type = item["type"]
        etype = type_map.get(raw_type, raw_type) if isinstance(raw_type, str) else raw_type
        raw_key = item.get("key", 0)
        key_value = key_map.get(raw_key, raw_key) if isinstance(raw_key, str) else raw_key
        _STATE["queue"].append(_Event(
            etype,
            key=key_value,
            button=item.get("button", 0),
            pos=tuple(item.get("pos", (0, 0))),
        ))

class _Display:
    def set_mode(self, size=(640, 480), *a, **kw):
        _STATE["size"] = tuple(size)
        print("display set_mode: " + str(tuple(size)))
        return SimpleNamespace(get_size=lambda: _STATE["size"])
    def set_caption(self, title, *a, **kw):
        _STATE["caption"] = str(title)
        print("display caption: " + str(title))
    def flip(self):
        _STATE["frames"] += 1
        return None
    update = flip

class _Clock:
    def __init__(self):
        self.frames = 0
    def tick(self, fps=60):
        self.frames += 1
        _STATE["frames"] += 1
        return 16

class _KeyModule:
    def get_pressed(self):
        keys = [False] * 512
        for k in _STATE["keys_down"]:
            if isinstance(k, int) and 0 <= k < 512:
                keys[k] = True
        return keys

class _MouseModule:
    def get_pos(self):
        return _STATE["mouse_pos"]

class Rect:
    def __init__(self, x, y, w, h):
        self.x, self.y, self.w, self.h = int(x), int(y), int(w), int(h)
    def colliderect(self, other):
        if not isinstance(other, Rect):
            return False
        return not (self.x + self.w <= other.x or other.x + other.w <= self.x or
                    self.y + self.h <= other.y or other.y + other.h <= self.y)
    def collidepoint(self, point):
        try:
            px, py = point
        except (TypeError, ValueError):
            return False
        return self.x <= px <= self.x + self.w and self.y <= py <= self.y + self.h
    def __repr__(self):
        return "Rect({}, {}, {}, {})".format(self.x, self.y, self.w, self.h)

_pg = SimpleNamespace(
    init=init,
    quit=quit,
    display=_Display(),
    time=SimpleNamespace(Clock=_Clock),
    event=SimpleNamespace(get=event_get),
    key=_KeyModule(),
    mouse=_MouseModule(),
    Rect=Rect,
    QUIT=QUIT, KEYDOWN=KEYDOWN, KEYUP=KEYUP,
    MOUSEBUTTONDOWN=MOUSEBUTTONDOWN, MOUSEBUTTONUP=MOUSEBUTTONUP, MOUSEMOTION=MOUSEMOTION,
    K_LEFT=K_LEFT, K_RIGHT=K_RIGHT, K_UP=K_UP, K_DOWN=K_DOWN,
    K_SPACE=K_SPACE, K_ESCAPE=K_ESCAPE,
    _STATE=_STATE,
    _event_post=event_post,
)

sys.modules["pygame"] = _pg
builtins.pygame = _pg

def loop_end():
    """นักเรียน/โค้ดทดสอบเรียกเพื่อบอกว่าจบ Game Loop แล้ว"""
    _STATE["finished"] = True
    return True

builtins.loop_end = loop_end
`;

/**
 * รันโค้ดนักเรียนใน Pyodide
 * @param {string} code โค้ด Python ที่นักเรียนเขียน
 * @param {number} lessonNumber บทเรียนที่ 1-6
 */
async function runStudentCode(code, lessonNumber) {
  await ensurePyodide();

  stdoutBuffer = [];
  stderrBuffer = [];
  const scenario = EVENT_SCENARIOS[lessonNumber] || EVENT_SCENARIOS[1];

  // ---------- stdout / stderr capture ----------
  pyodide.setStdout({ batched: (line) => {
    stdoutBuffer.push(String(line));
    if (stdoutBuffer.length > 500) stdoutBuffer.shift();
  } });
  pyodide.setStderr({ batched: (line) => {
    stderrBuffer.push(String(line));
    if (stderrBuffer.length > 500) stderrBuffer.shift();
  } });

  // รีเซ็ต namespace ต่อการรัน (ไม่ให้ตัวแปรของรันก่อนค้าง)
  const ns = pyodide.runPython("{}");
  studentGlobals = ns;

  try {
    // ติดตั้ง mock pygame + นิยาม helper ใส่ namespace ของนักเรียน
    pyodide.runPython(INSTALL_MOCK_PYGAME, { globals: ns });

    // เติมคิวเหตุการณ์ตามบทเรียน
    const scenarioJson = JSON.stringify(scenario);
    pyodide.runPython(
      `import json as _json\n_pg._event_post(_json.loads(${JSON.stringify(scenarioJson)}))\n`,
      { globals: ns }
    );

    // รันโค้ดนักเรียน ( synchronous — ถ้า infinite loop ฝั่ง main จะ terminate worker )
    pyodide.runPython(code, { globals: ns });

    // ถ้าโค้ดนักเรียนเขียน while loop แบบไม่มี QUIT จะมาถึงจุดนี้ไม่ได้
    // (ถูก timeout terminate) — แต่ถ้าเขียน loop ที่จบเองตาม scenario ให้ถือว่าสำเร็จ
    const report = pyodide.runPython(`
import json as _json
_json.dumps({
    "frames": int(_STATE["frames"]),
    "events": [str(e) for e in _STATE["events_log"]],
    "caption": str(_STATE["caption"]),
    "size": list(_STATE["size"]),
})
`, { globals: ns });

    self.postMessage({
      type: "result",
      stdout: stdoutBuffer.join("\n"),
      stderr: stderrBuffer.join("\n"),
      report: JSON.parse(report),
      ok: stderrBuffer.length === 0,
    });
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    stderrBuffer.push(message);
    self.postMessage({
      type: "result",
      stdout: stdoutBuffer.join("\n"),
      stderr: stderrBuffer.join("\n"),
      report: null,
      ok: false,
      error: message,
    });
  }
}

self.onmessage = async (event) => {
  const data = event.data || {};
  if (data.type === "run") {
    try {
      await runStudentCode(String(data.code || ""), Number(data.lesson) || 1);
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      self.postMessage({
        type: "result",
        stdout: stdoutBuffer.join("\n"),
        stderr: stderrBuffer.join("\n") + "\n" + message,
        report: null,
        ok: false,
        error: message,
      });
    }
  }
};
