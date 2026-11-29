# AFE V0.1.0 硬件與渲染增補

微信小程序 V0.3.3 的實機截圖記錄 NRF_EPD_A2BB、0x19、「開源版韌體／相容模式」、4.2 吋三色 SSD1619 選項，以及抖動、下載數組、待辦、課表和名片的介面。小程序畫面只用於功能對照。Studio 的編碼和指令以公開 EPD-nRF5 原始碼與混色測試圖驗證。

## 硬件 Profile

Studio 解碼及 ARM 編譯使用同一份 profile。完整配置 `1413060504030202FF12070100` 的前 11 bytes 與上游 `EPD_CFG_52811` 相同。賣家標示 nRF52811、192 KiB Flash、24 KiB RAM 和 1100 mAh 電池。晶片實物、面板料號、SoftDevice、Bootloader 和恢復途徑仍須確認。[硬件 Profile](../hardware_profiles/nrf52811-ssd1619-bwr.json) · [硬件識別與唯讀步驟](HARDWARE_DISCOVERY.md) · [上游設定](https://github.com/tsl0922/EPD-nRF5/blob/7e3196193997bd6a4644610c41d54a76eff88760/EPD/EPD_service.c)

|欄位|完整配置 0-based index|小程序 GPIO 0-based index|值|
|---|---:|---:|---|
|MOSI、SCLK、CS、DC、RST、BUSY、BS|0–6|0–6|P0.20、P0.19、P0.06、P0.05、P0.04、P0.03、P0.02|
|Model ID|7|—|0x02|
|Wakeup|8|—|0xFF|
|LED|9|8|P0.18|
|EN|10|7|P0.07|
|模式、週首|11、12|—|0x01、0x00|

因此小程序字串 `141306050403020712` 最後兩欄是 EN、LED。Studio 在「開發」支援兩種唯讀解碼，未知欄位只在相應格式出現。連線時以 0004 的 `AFE` 簽名、schema 和 flags 判斷增補命令，版本值、名稱及 GPIO 可用作相容性線索。[上游 epd_config_t](https://github.com/tsl0922/EPD-nRF5/blob/7e3196193997bd6a4644610c41d54a76eff88760/EPD/EPD_config.h)

## 韌體與傳輸

原生 INFO_CLOCK 沿用 RTC、`ble_epd_on_timer`、`epd_gui_update`、`DrawGUI`、SSD16xx 全刷和 panel sleep。預設至少隔 5 分鐘才再觸發自主刷新。經 FDS 確認的設置仍從同一個 20-byte record 恢復。上游 v1.9 對應 0x19，`SSD16xx_Write_Ram` 讀高 nibble 判斷位面開頭，低 nibble 0xF 代表黑位面。固定開發基線的 Web/MCU 另以 `rle=1` 宣告新 flags。Studio 依設備回報走相應路徑。[上游 v1.9 寫入](https://github.com/tsl0922/EPD-nRF5/blob/eba22468c44e089d19d51c56cfebb6730cf359b1/EPD/SSD16xx.c) · [AFE 協議](PROTOCOL.md)

「開發」可調 GATT value 上限，預設 244 bytes，包含 2 bytes opcode 和 flags。實際採設備回報、使用者設定及 244 三者的最小值，初始值 20。預設每包要求 ATT 回應。啟用批次時，預設每第 10 包以及每個位面末包要求 ATT 回應，其餘用 write without response，由已授權 characteristic 能力決定。這是 Studio 的批次規則。小程序設定值未提供該軟件的封包實作。

傳送前逐位面驗證分包與解壓結果，記錄 CRC、位元組、寫入回應、速率和用時。AFE 宣告 bit4 時，先以 0x44 建立一筆 CRC 交易，再用 0x45 驗證黑紅順序、完整 30,000 bytes 及 CRC，通過才觸發完整刷新。韌體回報 BUSY 等待是否逾時。Legacy 路徑回報 ATT 寫入及刷新指令送出狀態。斷線或寫入失敗後，可在冷卻期結束時向同一裝置重傳完整快照。

裝置開發區可列出 Web Bluetooth 授權的 GATT、匯出診斷 JSON。重啟、重設與 HEX 操作須先比對候選型號、配置及相容韌體，再由使用者解鎖單次操作。重設另外要求輸入設備名稱。AFE 重設把顯示設定及天氣清成預設值，保留 GPIO 與開機頁。已識別的 0x19 重設走上游 0x99，清除原生設定並重啟。HEX 只允許 01 控制器初始化與 AFE 42 查統計。

## 渲染與 Display Lab

|內容層|處理方式|
|---|---|
|照片與色階樣本|先以 1×／2×／3×／4× 取樣比對，再面積平均至實際像素。套用 gamma、亮度、對比、紅色靈敏度和抖動強度。依算法調節 RGB 殘差或 Bayer 閾值。|
|文字與數字|宋體／襯線系統字型優先處理中文，數字及拉丁字用 Sans-serif，保留 Studio 原有黑、白、紅分色閾值與局部筆畫補償。七段數字沿用既有幾何。|
|圖元與 QR|在整數位置合成。QR 四模組留白，至少 2 px／模組。保留圖層疊放順序。|
|地理、雷達與衛星|底圖先轉黑白。RainViewer 色階和透明度轉為可見回波類別，衛星採相對亮度／極性分級。再合成位置標記、線條及說明。這些分級屬視覺化。|

誤差擴散可在 Floyd–Steinberg、Jarvis–Judice–Ninke、Stucki、Burkes、Sierra 及 Atkinson 用蛇形掃描。None 使用閾值，Bayer 使用 4×4 有序矩陣。調試頁可切換八格總覽或指定 A/B。照片可從同一檔案載入，灰階及紅色預設樣本可重複比較。地理、雷達和衛星的示例為合成測試圖，另提供像素格線、字型及邊緣補償。選取任何比較格會把該份 400×300 結果移到主預覽，可用舊的「傳送測試圖」測屏。已驗證預設須由使用者確認已看過實屏，保存在本瀏覽器。

## 位圖編譯器

匯出以當前畫面所用的位面為準。原生尺寸 400×300，原點左上，逐行由左至右，MSB-first。RAW BIN 依黑、紅位面串接。每面 stride 50、長度 15,000 bytes。針對上游 Web 編碼，黑像素清黑位，紅像素清黑位與紅位，紅位有優先權。獨立比對 v1.9 與固定開發版本的 `processImageData(..., "threeColor")`，混色圖 30,000 bytes 完全相同，CRC32 為 `6850b4db`。另有跨 byte、跨列及右下像素的已知值測試。[上游 v1.9 編碼](https://github.com/tsl0922/EPD-nRF5/blob/eba22468c44e089d19d51c56cfebb6730cf359b1/html/js/dithering.js)

|匯出|規格|
|---|---|
|PNG|由 BWR 位面解碼出的預覽。|
|RAW BIN、黑或紅 BIN|上游圖像位面順序與極性，可與 metadata 的 CRC 核對。|
|Packed 2-bit|MSB-first，每列獨立對齊，stride 100，00 白、01 黑、10 紅。|
|C Array|含尺寸、stride、兩個位面及組合 CRC32 的 C header。|
|RLE 位圖|壓縮的是 BWR 索引。每組 2 bytes，第一個為連續數量 1–255，第二個為顏色 0–2，允許跨列。可用 MCU 專案的候選解碼器逐行讀取。|
|JSON metadata|列出尺寸、色盤、各檔長度、格式、stride、IEEE CRC32，以及相對 packed 2-bit 的 RLE 壓縮比。|

AFE 設備圖像儲存配額仍是零。BLE 的 EPD-nRF5 RLE 壓縮位面 bytes，與匯出用 palette RLE 分屬兩種格式。位面輸出和 QR 運算均在本機執行。QR 生成器使用隨附的 qrcode-generator 1.4.4，MIT 授權。

## 變數模板

「變數模板」包含資訊時鐘、月曆、待辦、每週課表、工作輪班表、倒數、個人名片、QR、Wi-Fi QR、自訂 JSON。用座標工具編輯圖元位置，或修改 JSON。套用後可用 Studio 預覽、匯出或作為圖片傳送。資訊時鐘與月曆另有設備原生切換。裝置仍以編譯在韌體的頁面及可同步資料運作。[JSON Schema](../../studio/template.schema.json)

|變數來源|格式|
|---|---|
|Static|本次輸入，可填預設或清空。支援 text、lines、date、number、security 及 secret。日期用 YYYY-MM-DD。待辦每行一項，課表與輪班表用 `|` 分欄。|
|Dynamic|`weather.location`、`weather.temperature`、`weather.description`、`weather.humidity`、`weather.rain`，或既有資料源設定中的 `json.a.b`。啟用資料源後可按「更新外部資料」。|
|Native|以本機時間計算 `clock.time`、`clock.date`、`clock.weekday` 或 `clock.lunar`。|

版面按 `widgets` 順序畫，X/Y/W/H 設在 400×300 範圍。圖元可用 `"value":{"bind":"title"}` 或文字常量。ID 使用 ASCII 字母開頭。可選 `color`、`size`、`align` 等欄。特殊圖元包含 `clock`、`calendar`、`week`、`shifts`、`countdown`、`photo`、`qr`、`wifi`。照片圖元取自「版面照片」，可用 `cover`、`contain` 或 `stretch`。名片的 QR 內容留空時使用網址。Wi-Fi 密碼透過 secret 綁定位，不寫入本機儲存、日誌或上一次畫面快取。Wi-Fi QR 可手動傳送；自動輪播跳過含 secret 的模板和內建名片。

```json
{
  "schema": 1,
  "name": "我的便箋",
  "background": "white",
  "variables": [
    {"id": "title", "scope": "static", "type": "text", "default": "今日計劃"},
    {"id": "date", "scope": "native", "type": "date", "source": "clock.date"}
  ],
  "widgets": [
    {"id": "title", "type": "text", "x": 16, "y": 16, "w": 368, "h": 36, "size": 26, "value": {"bind": "title"}},
    {"id": "date", "type": "text", "x": 16, "y": 62, "w": 368, "h": 28, "value": {"bind": "date"}}
  ]
}
```

## 重現驗證

`firmware/build.sh` 跑 C 渲染、RTC、BUSY、儲存及接收端交易測試。從 repository 根目錄執行 `node firmware/tests/studio-unit.js` 驗證色盤、八種 kernel、圖像分包與格式。Chromium 測試 `python3 firmware/tests/studio.py` 使用模擬 GATT 跑兩種韌體路徑。安裝 `zxing-cpp` 可額外用獨立掃碼器讀取兩款實際匯出的 QR。研究 ELF 的記憶體數字見 linker 報告。[記憶體預算](MEMORY_BUDGET.md) · [實機驗收](HARDWARE_ACCEPTANCE.md)
