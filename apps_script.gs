/**
 * Pygame Event Quest — Google Apps Script backend
 * ------------------------------------------------------------
 * วิธีใช้
 *   1) เปิด Google Sheet ฐานข้อมูล (ไฟล์ "webapp")
 *   2) เมนู Extensions → Apps Script
 *   3) ลบโค้ดเดิมทั้งหมด แล้ววางโค้ดไฟล์นี้แทน
 *   4) กด Save
 *   5) Deploy → Manage deployments → เลือก deployment เดิม → กดรูปดินสอ
 *      → Version: New version → Deploy
 *      (URL /exec เดิมจะใช้ได้ต่อ ไม่ต้องเปลี่ยนใน .env)
 *
 * หมายเหตุ: โค้ดนี้ใช้ SpreadsheetApp.openById เพื่อชี้ไฟล์ฐานข้อมูลตรงตัว
 * จึงไม่ต้องผูกสคริปต์กับชีตใดชีตหนึ่ง และไม่ว่าสคริปต์จะถูกสร้างจากไฟล์ไหนก็ใช้ได้
 */

const SPREADSHEET_ID = "1eZ1wAR5dPV_rmwVg8E-zHIjoV-ZEc0ASjUvcrawJxlo";
const SHEET_NAME = "webapp";
const XP_PER_MISSION = 20;
const MAX_XP = 120;
const LESSON_COUNT = 6;

const HEADER = [
  "user_id", "password", "name", "role", "pre_test_score", "post_test_score",
  "lesson_1", "lesson_2", "lesson_3", "lesson_4", "lesson_5", "lesson_6",
  "total_points", "badges_earned", "nickname"
];

/** เปิดชีตและมั่นใจว่ามี Header ครบ */
function getSheet_() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADER);
  }
  return sheet;
}

/** ค้นหาตำแหน่งคอลัมน์จากชื่อ Header (1-based) */
function columnMap_(headerRow) {
  const map = {};
  headerRow.forEach(function (name, index) {
    map[String(name).trim().toLowerCase()] = index + 1;
  });
  return map;
}

function writeProgressRow_(sheet, rowNumber, columns, completed, xp) {
  const cells = [];
  for (let lesson = 1; lesson <= LESSON_COUNT; lesson += 1) {
    const col = columns["lesson_" + lesson];
    if (col) cells.push({ lesson: lesson, col: col });
  }
  if (cells.length > 0) {
    const cols = cells.map(function (c) { return c.col; });
    const first = Math.min.apply(null, cols);
    const last = Math.max.apply(null, cols);
    if (last - first + 1 === cols.length) {
      // เขียนครั้งเดียวเป็นบล็อก → คนอ่านชีตไม่เห็นแถวครึ่งเดียวระหว่างเขียน
      const row = [];
      for (let c = first; c <= last; c += 1) row.push("");
      cells.forEach(function (cell) {
        if (completed.indexOf(cell.lesson) !== -1) row[cell.col - first] = 1;
      });
      sheet.getRange(rowNumber, first, 1, row.length).setValues([row]);
    } else {
      cells.forEach(function (cell) {
        sheet.getRange(rowNumber, cell.col)
          .setValue(completed.indexOf(cell.lesson) !== -1 ? 1 : "");
      });
    }
  }
  const pointsCol = columns["total_points"];
  if (pointsCol) sheet.getRange(rowNumber, pointsCol).setValue(xp);
}

function isDone_(value) {
  if (value === true) return true;
  const text = String(value == null ? "" : value).trim().toLowerCase();
  if (!text) return false;
  const num = Number(text);
  if (!Number.isNaN(num)) return num > 0;
  return text !== "false" && text !== "no" && text !== "-" && text !== "none" && text !== "null";
}

function levelForXp_(xp) {
  const safe = Math.max(0, Number(xp) || 0);
  return Math.floor(safe / XP_PER_MISSION) + 1;
}

function csvEscape_(value) {
  return '"' + String(value == null ? "" : value).replace(/"/g, '""') + '"';
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * GET → ส่งข้อมูลนักเรียนทั้งห้องเป็น CSV (แถวแรกเป็น Header)
 * Backend ใช้ข้อมูลนี้สำหรับ Login และ Leaderboard
 */
function doGet(e) {
  try {
    const sheet = getSheet_();

    const values = sheet.getDataRange().getValues();
    const lines = values.map(function (row) {
      return row.map(csvEscape_).join(",");
    });
    return ContentService
      .createTextOutput(lines.join("\r\n"))
      .setMimeType(ContentService.MimeType.CSV);
  } catch (err) {
    return ContentService
      .createTextOutput("error," + csvEscape_(String(err)))
      .setMimeType(ContentService.MimeType.CSV);
  }
}

/** เพิ่มคอลัมน์ถ้ายังไม่มีในแถว Header แล้วคืนเลขคอลัมน์ (1-based) */
function ensureColumn_(sheet, columns, colName) {
  const key = String(colName).trim().toLowerCase();
  if (columns[key]) return columns[key];
  const newCol = sheet.getLastColumn() + 1;
  sheet.getRange(1, newCol).setValue(colName);
  columns[key] = newCol;
  return newCol;
}

/** เขียนข้อความแบบ Plain Text ป้องกัน Google Sheets แปลงเป็นสูตรหรือตัดเลข 0 นำหน้า */
function writePlainText_(sheet, rowNumber, colNumber, text) {
  const cell = sheet.getRange(rowNumber, colNumber);
  cell.setNumberFormat("@");
  cell.setValue(String(text == null ? "" : text));
}

/**
 * POST → รองรับ 3 action:
 *   1) "progress"        : { action, student_id, completed_missions: [1,2,3] }
 *   2) "update_nickname" : { action, student_id, nickname }
 *   3) "change_password" : { action, student_id, new_password }
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    let body = {};
    if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents);
    }

    const action = String(body.action || "").trim();
    if (action !== "progress" && action !== "update_nickname" && action !== "change_password") {
      return jsonOut_({ ok: false, error: "unsupported_action" });
    }

    const studentId = String(body.student_id || "").trim();
    if (!studentId) {
      return jsonOut_({ ok: false, error: "missing_student_id" });
    }

    // คนทั้งห้องอาจส่งพร้อมกัน: ล็อกเพื่อให้ "อ่าน → รวม → เขียน" ไม่ทับกัน
    // รอคิวได้สูงสุด 30 วินาที ถ้ารอไม่ได้ให้ตอบ busy (backend แสดงว่าซิงก์ไม่สำเร็จ แต่ไม่ทำข้อมูลพัง)
    if (!lock.tryLock(30000)) {
      return jsonOut_({ ok: false, error: "busy" });
    }

    const sheet = getSheet_();
    const values = sheet.getDataRange().getValues();
    if (values.length === 0) {
      return jsonOut_({ ok: false, error: "empty_sheet" });
    }
    const columns = columnMap_(values[0]);

    for (let i = 1; i < values.length; i += 1) {
      if (String(values[i][0]).trim() !== studentId) continue;
      const rowNumber = i + 1;

      if (action === "update_nickname") {
        const nickname = String(body.nickname == null ? "" : body.nickname).trim().slice(0, 30);
        const nickCol = ensureColumn_(sheet, columns, "nickname");
        writePlainText_(sheet, rowNumber, nickCol, nickname);
        return jsonOut_({
          ok: true,
          student_id: studentId,
          nickname: nickname
        });
      }

      if (action === "change_password") {
        const newPassword = String(body.new_password == null ? "" : body.new_password);
        if (newPassword.length < 4 || newPassword.length > 128) {
          return jsonOut_({ ok: false, error: "invalid_password_length" });
        }
        const pwCol = columns["password"];
        if (!pwCol) {
          return jsonOut_({ ok: false, error: "password_column_missing" });
        }
        writePlainText_(sheet, rowNumber, pwCol, newPassword);
        return jsonOut_({
          ok: true,
          student_id: studentId
        });
      }

      // action === "progress"
      let completed = [];
      if (Array.isArray(body.completed_missions)) {
        completed = body.completed_missions
          .map(function (n) { return parseInt(n, 10); })
          .filter(function (n) { return Number.isInteger(n) && n >= 1 && n <= LESSON_COUNT; });
      }
      completed = Array.from(new Set(completed)).sort(function (a, b) { return a - b; });

      // รวมกับค่าที่มีอยู่แล้ว (union) เสมอ — กันการเขียนทับกันเมื่อมีคนส่งพร้อมกัน
      const doneSet = {};
      for (let lesson = 1; lesson <= LESSON_COUNT; lesson += 1) {
        const col = columns["lesson_" + lesson];
        if (!col) continue;
        if (isDone_(values[i][col - 1])) doneSet[lesson] = true;
      }
      completed.forEach(function (lesson) { doneSet[lesson] = true; });

      const finalCompleted = Object.keys(doneSet)
        .map(function (n) { return parseInt(n, 10); })
        .filter(function (n) { return Number.isInteger(n) && n >= 1 && n <= LESSON_COUNT; })
        .sort(function (a, b) { return a - b; });

      const xp = Math.min(finalCompleted.length * XP_PER_MISSION, MAX_XP);
      const level = levelForXp_(xp);

      writeProgressRow_(sheet, rowNumber, columns, finalCompleted, xp);

      return jsonOut_({
        ok: true,
        student_id: studentId,
        xp: xp,
        level: level,
        completed: finalCompleted
      });
    }

    return jsonOut_({ ok: false, error: "student_not_found" });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  } finally {
    try {
      lock.releaseLock();
    } catch (ignored) {
      // ไม่ได้ถือล็อกอยู่ (เช่น กรณี validation error) — ไม่ต้องทำอะไร
    }
  }
}
