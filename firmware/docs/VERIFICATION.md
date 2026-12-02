# 驗證記錄

## V0.1.1 無線部署查核

|狀態|證據|
|---|---|
|Implemented|13-byte GATT Profile、DFU 唯讀探索、本機 SHA-256／發布清單、Nordic ZIP 檢查、分區與版本政策、條件式簽署及發布。|
|Compiled|兩次 GNU Arm Embedded 12.2.1 編譯得到相同研究 ELF 與 application hash。應用 57,212 bytes，候選區剩 132 bytes。|
|Emulator-tested|72 小時 RTC、整分鐘排程、離線輪播與 BUSY；33 個 FDS 中斷邊界、CRC、兩代設定、十張原生 PNG。預設最短刷新間隔沿用 5 分鐘。|
|Host／Browser-tested|7 項 OTA 測試包含 Nordic pc-nrfutil 6.1.7 產生的惰性 fixture、錯公鑰、內容篡改、候選分區、單／雙銀行及回退。Studio Chromium 模擬 FE59、權限、SHA-256、日誌與 0x19／AFE 傳圖，測試確認探索沒有寫入 DFU characteristic。|
|Hardware-confirmed|使用者的 iPhone nRF Connect 讀到 0x19、13 bytes 設定、FE59 與 Without Bonds UUID／屬性。|
|Hardware-tested|真實設備的 AFE 刷新、自主運行、DFU 安裝、回退和中斷恢復待樣機測試。|
|Deployment-ready|暫無已核准硬件組合及套件。|
|Blocked|缺少晶片與面板身份、SoftDevice／Bootloader／分區和信任公鑰證據、原廠相容恢復 ZIP，以及同板版的安裝／中斷恢復驗證。|

## V0.1.0 研究與回歸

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

## 硬件與渲染增補

|測試|結果|
|---|---|
|候選 nRF52811 GNU Arm Embedded 12.2.1，-Oz / LTO|負載區段佔 57,212 / 57,344 bytes，RAM 與 Flash 閘門通過。|
|固定 400×300 混色圖|v1.9 與 7e319619 的 Web 編碼與 Studio 逐 byte 一致，CRC32 6850b4db。測試索引為 (x×71 + y×13 + floor(x/4)×floor(y/8)) mod 3。|
|節點渲染及封包單元測試|八種不同的決定性輸出、蛇形、照片與文字分流、MSB 首位、兩種位面旗標、分片、RLE、CRC、模板邊界通過。|
|C 圖片交易測試|驗證兩個位面、交易 ID、CRC、期限及錯序。|
|Chromium 本機及 mock GATT|八算法總覽、A/B、JSON 版面位置及資料綁定、照片疊 QR、全部位圖格式、AFE／0x19 批次、錯誤後重傳、受限操作、離線重載通過。|
|zxing-cpp|解碼 Studio PNG 中的一般 QR、照片上的 QR 及 Wi-Fi QR。|
