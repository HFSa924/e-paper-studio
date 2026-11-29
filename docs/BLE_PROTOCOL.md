# BLE 與位圖協議

EPD Service 為 `62750001-d828-918d-fb46-b6c11c675aec`。`0002` 寫入及通知，`0003` 讀韌體版本。AFE 另以 `0004` 回報能力。探索、通知及寫入和當前連線代數綁定，舊連線的句柄失效。

|階段|原韌體 0x19|本分支 AFE|
|---|---|---|
|讀取配置與長度|EPD 初始化及裝置通知。未回報長度時 20 bytes|相同探索流程，另讀 AFE magic、協議版本及能力位元|
|傳位面|0x30 舊版 flags，先黑後紅|0x30 上游新版 flags，依能力選用線上 RLE|
|請求刷新|0x05。UI 顯示已送出及本機保護等待|有能力 bit 4 才使用 0x44 宣告 CRC 與交易 ID，0x45 驗證長度、位面順序和 CRC，韌體於 BUSY 結束後回覆|
|原生日曆及時鐘|0x20，UTC 秒大端及有符號整數小時時區|保留 0x20；有能力 bit 3 時以 0x43 和分鐘偏移校時及啟動自主資訊鐘|

常規封包採 Web Bluetooth 有回應寫入。開發工具的批次傳輸可調整有回應寫入的間距及每包容量。對 0x19，ACK 指 GATT 操作，傳輸中斷後重傳完整畫面。AFE 圖片交易須有設備 ACK；timeout 或 BUSY 異常會保留錯誤並釋放佇列。 [完整 AFE 協議](../firmware/docs/PROTOCOL.md)

## 位圖

一張圖為兩個 15,000 bytes 位面。行序由上至下、列從左至右，stride 50 bytes，MSB 對應左方像素。位面為低有效，兩位面競爭時以紅為先。圖元先在原生 400 × 300 量化後打包。預覽 PNG／BMP 可正常檢視，RAW BIN 與 C Array 按上述極性，PNG／BMP 和 packed BWR 各有自己的 metadata。壓縮資產 RLE 是指定長度加色碼。BLE 線上 RLE 使用 EPD-nRF5 編碼。 [編碼及傳輸測試](../firmware/tests/studio-unit.js)
