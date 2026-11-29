# 驗證記錄

|測試|實際結果|涵蓋範圍|
|---|---|---|
|arm-none-eabi-gcc 12.2.1 / newlib-nano / LTO|研究 ELF 已連結，Flash 與 RAM 閘門通過|52811 startup、SDK、BLE、FDS、GUI、應用源碼及候選分區；數值見 MEMORY_BUDGET.md|
|host C RTC|72 × 3600 次取樣、4320 個分鐘邊界，跨多次 counter wrap|時基及分鐘事件，沒有 BLE 依賴|
|host C RTC / BUSY / playlist|72 小時、846 次 full 嘗試，最後一日 282 次|5 分下限、28 秒一般 BUSY、每第 11 次 372 秒 BUSY、天氣逾期跳過；不是實體刷新耗時|
|Mock FDS|32-byte 記錄的 33 個斷點、兩代選擇、同內容重送與 pending busy 通過|編譯實際 EPD_config.c 配 Nordic API 替身，另有 byte-level journal 中斷測試|
|PNG|10 個 400 × 300 輸出逐檔 SHA-256 相符|INFO Light/Dark/Hybrid、digital、month、weather、offline、invalid、radar、status|
|Chromium + mock GATT|legacy 0x19 只收到 0x01；AFE 收到 20-byte 設定及 0x43 時間，UI 收到持久化 ACK|現有 Studio 正常入口、能力探索、前端 CRC 與版本 fallback|
|實機|Hardware-tested 待執行|原生韌體斷線時鐘是用戶先前觀察。AFE 無實機 flash、電流或面板壽命資料。|

重現命令見 README。PNG SHA-256 涵蓋編碼後的檔案；不同的 Pillow / zlib 版本可能改變壓縮位元組。模擬圖像、記憶體及 GATT 各測試的輸出不能相互替代。
