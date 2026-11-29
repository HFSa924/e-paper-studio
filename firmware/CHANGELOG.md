# V0.1.0 · 研究版

- 在原生 GUI 與 EPD Service 加入 INFO_CLOCK、三主題、本地週曆與天氣。保留上游數字幾何、字型及月曆。
- nRF52811 成為唯一預設研究 target，設定嚴格 application linker 和固定 1600-byte strip。改為整數 ISO 週計算，修正舊時鐘格式字串及 printf 失敗長度處理。
- RTC 以硬件 counter 差值維持 UTC，提供分鐘 timezone offset、開機有效性及斷線排程；FDS 完成再恢復設定。原生 BLE / GPIO 事件在 52811 排程器串行執行。
- 引入兩代 CRC 快照、FDS ACK、舊韌體唯讀能力探索、模型天氣 TTL、睡眠、最短間隔、夜間及本地輪播。
- 加入 GNU research ELF、Flash / RAM budget gate、原生 PNG、模擬 RTC / BUSY / Flash 及 Chromium GATT 測試。沒有發布 HEX、OTA ZIP 或修改 GitHub Pages 部署。
