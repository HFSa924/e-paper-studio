# AFE 整合狀態

Studio 先探索 EPD 服務、版本與能力。0x19 保持 Legacy 路徑。有效 AFE magic 與適用能力位元啟用自主資訊鐘、設定／氣象同步及完成回覆。研究協議沿用 AFE V0.1.0。

|範圍|狀態|
|---|---|
|MCU 本地 RTC、離線資訊時鐘、日曆、天氣及旋轉頁|已實作。nRF52811 編譯與模擬通過。真實 BLE 斷開自主運行待實機。|
|設定／天氣 FDS、CRC、原子提交及開機恢復|已實作。實際 FDS 介面的 mock、掉電與重啟測試通過。真實 Flash 中斷和斷電待實機。|
|時間有效性、最小刷新週期、BUSY、去重|已實作並測試。顯示耗時、面板壽命及功耗仍待量測。|
|外部快取、圖元、資產編譯|Studio 可渲染及匯出圖像。AFE 的 RAM 解碼演示使用有限緩衝。任意 MCU 模板、大量資產存儲及新交易 schema 仍待擴充。|
|分區與發布|編譯使用候選 layout。需確認晶片、SoftDevice、Bootloader、FDS 位置、面板、簽署及還原途徑才可鎖定實機發布。|
|Secure DFU|已記錄 0x19 的 FE59／Without Bonds 實機入口。Studio 可唯讀探索與查核本機 ZIP。已安裝 Bootloader 的金鑰、版本規則及恢復包尚待驗證。 [相容性報告](../firmware/docs/FIRMWARE_COMPATIBILITY.md)|

MCU 顯示路徑使用原生 GUI、SSD16xx 完整刷新及 1,600-byte strip。RTC 在持續供電下可排程。重啟後若沒有可信時間來源，會顯示需要校時。每分鐘刷新是實驗選項，標準資訊間隔採 5 分鐘。全斷電時間、USB 資料能力及外置 SPI Flash 仍缺硬件證據。 [記憶體與開發](../firmware/README.md) · [實機驗收](../firmware/docs/HARDWARE_ACCEPTANCE.md)

網路更新需同意後由 Studio 取得。AFE 在 BLE 斷開後使用既有時間和最後資料，過期資料有狀態提示。全天候擷取新資料需外部常駐 BLE 網關。
