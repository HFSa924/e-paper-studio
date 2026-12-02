# AFE Lite · Owner SWD and Secure DFU

- 以 Nordic 原版驗證程式建構 nRF52811／S112 自有 Bootloader，驗證 App-only 更新和開機簽章。
- 編譯並檢查完整 192 KiB Flash、雙份 settings、SoftDevice、App 和配套 P‑256 OTA，保留原版 FDS 分區與 SSD1619 App。
- 提供 J-Link／DAPLink 燒錄指南、可重現構建及 GitHub Actions 驗證。實機狀態待驗。

# AFE Lite · Experimental Direct OTA

- 加入接受單銀行風險的審核流程。已授權簽署的 ZIP 通過實機身份、公鑰、映像、分區及版本驗證後才匯出。
- 固定 SSD1619 BWR 渲染分支，將 Lite heap 預留由 8 KiB 降至 4 KiB，沿用 1,600 B 分帶緩衝。
- 自動構建發布 ARM 分區、DFU 參考 metadata 與 SHA‑256 報告，記錄 v1.9 簽章源碼差異。實機簽署相容性仍待核實。

# AFE Lite · v1.9 OTA 構建

- 固定 EPD-nRF5 v1.9 編譯未更改的上游 C 原始碼，並編譯使用 SSD1619 BWR 的 AFE Lite。
- Lite 驗證 FICR 與 GPIO、支援 v1.9 和 AFE 傳圖分片，以及 5 分鐘刷新下限。
- 建立 Nordic app-only Experimental 封裝、SHA-256／P-256 查核與 GitHub Actions 構建。硬件部署仍為 Blocked。

# V0.1.1

- 收錄原廠 0x19 的 13-byte 設定、FE59 與 Without Bonds 實機 GATT 證據。
- 加入研究構建與 Nordic app-only OTA 驗證、條件式簽署、版本及恢復銀行檢查。AFE GATT 版本為 0x1B，既有協議仍為 1。
- 實機簽署、分區及恢復發布維持 Blocked。原生渲染、五分鐘刷新保護及 FDS 設定行為沿用。

# V0.1.0 · 硬件與渲染增補

- 新增 nRF52811 候選 profile，對應 GATT 13 bytes 和小程序 GPIO 9 bytes，產生共用韌體預設。
- Studio 加入八種抖動、色調校正、內容分層、A/B、實屏預設與七類位圖匯出。以 v1.9 和固定上游基線的全幅 BWR 測試圖比對。
- 加入 Static／Dynamic／Native 變數、九款模板、JSON 版面編輯及在地 QR。裝置持續使用原生資訊時鐘、月曆和天氣。
- legacy 0x19 保留原生指令和 nibble flags，AFE 可用 0x44／0x45 進行完整位面 CRC 交易。開發工具可批次寫入、診斷、重啟、受限重設及可恢復傳輸。
- 縮短 ASCII 點陣與格式化緩衝區，在 nRF52811 候選 application 區域內保留原有 GPIO、SPI、FDS 與顯示驅動。實機發布待硬件確認。

# V0.1.0 · 研究版

- 在原生 GUI 與 EPD Service 加入 INFO_CLOCK、三主題、本地週曆與天氣。保留上游數字幾何、字型及月曆。
- nRF52811 成為唯一預設研究 target，設定嚴格 application linker 和固定 1600-byte strip。改為整數 ISO 週計算，修正舊時鐘格式字串及 printf 失敗長度處理。
- RTC 以硬件 counter 差值維持 UTC，提供分鐘 timezone offset、開機有效性及斷線排程；FDS 完成再恢復設定。原生 BLE / GPIO 事件在 52811 排程器串行執行。
- 引入兩代 CRC 快照、FDS ACK、舊韌體唯讀能力探索、模型天氣 TTL、睡眠、最短間隔、夜間及本地輪播。
- 加入 GNU research ELF、Flash / RAM budget gate、原生 PNG、模擬 RTC / BUSY / Flash 及 Chromium GATT 測試。沒有發布 HEX、OTA ZIP 或修改 GitHub Pages 部署。
