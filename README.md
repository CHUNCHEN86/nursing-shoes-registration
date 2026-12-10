# 護理部工作鞋申請系統（Google Apps Script）

本儲存庫用於託管與版本控制「護理部工作鞋申請」的 Google Apps Script 後端程式碼（`code.gs`）。

## 功能說明
- **網頁與 API 進入點（`doGet`）**：
  - 帶 `?api=1`：回傳啟用中的單位、品牌與尺寸選項（JSON 格式）。
  - 一般開啟：回傳 `Index.html` 登記表單畫面。
- **讀取啟用選項（`fetchActiveOptions`）**：讀取「選項設定」分頁，僅納入狀態為「啟用」的資料。
- **查詢既有登記（`checkExistingByStaffId`）**：依人事號查詢「登記紀錄」分頁中的歷史登記資料。
- **寫入登記紀錄（`saveRegistrationRecord` / `doPost`）**：驗證必填欄位與「其他」尺寸備註，並使用 `LockService` 排隊寫入「登記紀錄」分頁。

## 試算表結構需求
- **選項設定**：A 欄 單位、B 欄 品牌、C 欄 尺寸、D 欄 狀態（值為 `啟用` 才會納入）
- **登記紀錄**：A 欄 登記時間、B 欄 單位、C 欄 人事號、D 欄 姓名/申請人、E 欄 性別、F 欄 品牌、G 欄 尺寸、H 欄 備註
