/**
 * 網頁應用程式進入點
 * - ?api=1 ：回傳 JSON 選單資料
 * - 一般開啟 ：回傳登記表單畫面（Index.html）
 */
function doGet(e) {
  if (e && e.parameter && e.parameter.api === "1") {
    return buildOptionsJsonResponse();
  }

  return HtmlService.createTemplateFromFile("Index")
    .evaluate()
    .setTitle("護理部工作鞋申請")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

/**
 * 讀取「選項設定」分頁（A: 單位, B: 品牌, C: 尺寸, D: 狀態）
 * 僅納入狀態為「啟用」的資料
 */
function fetchActiveOptions() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const optionSheet = ss.getSheetByName("選項設定");
  if (!optionSheet) {
    throw new Error("找不到「選項設定」分頁，請確認工作表名稱。");
  }

  const rows = optionSheet.getDataRange().getValues();
  const unitSet = new Set();
  const brandSizeMap = {};

  for (let r = 1; r < rows.length; r++) {
    const unit = rows[r][0] ? String(rows[r][0]).trim() : "";
    const brand = rows[r][1] ? String(rows[r][1]).trim() : "";
    const size = (rows[r][2] !== "" && rows[r][2] !== null && rows[r][2] !== undefined)
      ? String(rows[r][2]).trim()
      : "";
    const status = rows[r][3] ? String(rows[r][3]).trim() : "";

    if (status !== "啟用") continue;

    if (unit) {
      unitSet.add(unit);
    }

    if (brand && size) {
      if (!brandSizeMap[brand]) {
        brandSizeMap[brand] = [];
      }
      if (!brandSizeMap[brand].includes(size)) {
        brandSizeMap[brand].push(size);
      }
    }
  }

  return {
    units: Array.from(unitSet),
    brands: Object.keys(brandSizeMap),
    brandSizes: brandSizeMap
  };
}

/**
 * 打包 JSON 回傳（給 ?api=1 呼叫）
 */
function buildOptionsJsonResponse() {
  try {
    const data = fetchActiveOptions();
    return ContentService.createTextOutput(JSON.stringify({
      status: "success",
      ...data
    })).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      status: "error",
      message: err && err.message ? err.message : "讀取選項設定時發生未知錯誤。"
    })).setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * 查詢「登記紀錄」中是否已有相同人事號的登記資料
 * 預期欄位順序：A:登記時間, B:單位, C:人事號, D:姓名/申請人, E:性別, F:品牌, G:尺寸, H:備註
 */
function checkExistingByStaffId(staffIdInput) {
  const targetId = staffIdInput ? String(staffIdInput).trim().toLowerCase() : "";
  if (!targetId) {
    return { exists: false, count: 0, records: [] };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const recordSheet = ss.getSheetByName("登記紀錄");
  if (!recordSheet) {
    return { exists: false, count: 0, records: [] };
  }

  const lastRow = recordSheet.getLastRow();
  if (lastRow < 2) {
    return { exists: false, count: 0, records: [] };
  }

  const tz = ss.getSpreadsheetTimeZone() || "Asia/Taipei";
  const rows = recordSheet.getRange(2, 1, lastRow - 1, 8).getValues();
  const matched = [];

  for (let i = 0; i < rows.length; i++) {
    const rowStaffId = rows[i][2] ? String(rows[i][2]).trim().toLowerCase() : "";
    if (rowStaffId === targetId) {
      const rawTime = rows[i][0];
      const formattedTime = (rawTime instanceof Date && !isNaN(rawTime.getTime()))
        ? Utilities.formatDate(rawTime, tz, "yyyy/MM/dd HH:mm")
        : String(rawTime || "");

      matched.push({
        time: formattedTime,
        unit: rows[i][1] ? String(rows[i][1]).trim() : "",
        staffId: rows[i][2] ? String(rows[i][2]).trim() : "",
        name: rows[i][3] ? String(rows[i][3]).trim() : "",
        gender: rows[i][4] ? String(rows[i][4]).trim() : "",
        brand: rows[i][5] ? String(rows[i][5]).trim() : "",
        size: rows[i][6] ? String(rows[i][6]).trim() : "",
        note: rows[i][7] ? String(rows[i][7]).trim() : ""
      });
    }
  }

  return {
    exists: matched.length > 0,
    count: matched.length,
    records: matched
  };
}

/**
 * 寫入「登記紀錄」分頁（加入 LockService 避免多人同時送出造成寫入衝突）
 * 欄位順序：登記時間、單位、人事號、姓名/申請人、性別、品牌、尺寸、備註
 */
function saveRegistrationRecord(formPayload) {
  const lock = LockService.getScriptLock();
  const acquired = lock.tryLock(10000);
  if (!acquired) {
    throw new Error("目前登記人數較多，系統忙碌中，請稍後再試一次。");
  }

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const recordSheet = ss.getSheetByName("登記紀錄");
    if (!recordSheet) {
      throw new Error("找不到「登記紀錄」分頁，請確認工作表名稱。");
    }

    const payload = (formPayload && typeof formPayload === "object") ? formPayload : {};
    const unit = payload.unit ? String(payload.unit).trim() : "";
    const staffId = payload.staffId ? String(payload.staffId).trim() : "";
    const name = payload.name ? String(payload.name).trim() : "";
    const gender = payload.gender ? String(payload.gender).trim() : "";
    const brand = payload.brand ? String(payload.brand).trim() : "";
    const size = payload.size ? String(payload.size).trim() : "";
    const note = payload.note ? String(payload.note).trim() : "";

    if (!unit || !staffId || !name || !gender || !brand || !size) {
      throw new Error("請完整填寫單位、人事號、姓名／申請人、性別、品牌與尺寸。");
    }

    if (size === "其他" && !note) {
      throw new Error("尺寸選擇「其他」時，請務必填寫備註。");
    }

    const timestamp = new Date();
    recordSheet.appendRow([
      timestamp,
      unit,
      staffId,
      name,
      gender,
      brand,
      size,
      note
    ]);
    SpreadsheetApp.flush();

    return {
      status: "success",
      message: "登記已成功送出並寫入試算表！"
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 支援外部網頁以 fetch POST JSON 送出資料
 */
function doPost(e) {
  try {
    const rawBody = (e && e.postData && typeof e.postData.contents === "string" && e.postData.contents.trim() !== "")
      ? e.postData.contents
      : "{}";

    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch (parseErr) {
      throw new Error("請求內容不是有效的 JSON 格式。");
    }

    const result = saveRegistrationRecord(payload);
    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({
      status: "error",
      message: err && err.message ? err.message : "送出登記時發生未知錯誤。"
    })).setMimeType(ContentService.MimeType.JSON);
  }
}
