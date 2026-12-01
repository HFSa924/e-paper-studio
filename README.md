# E-Paper Studio V0.3.1

E-Paper Studio 是 400 × 300 黑白紅墨水屏的個人桌面資訊系統。網頁負責畫面編輯與資料同步。相容的 AFE 研究韌體可在 MCU 本地計時、顯示快取及輪播。原廠 EPD-nRF5 0x19 支援圖片傳輸和原生時鐘、日曆模式。

[開啟 Studio](https://hfsa924.github.io/e-paper-studio/) · [更新記錄](CHANGELOG.md) · [功能與驗證](docs/TEST_REPORT.md)

## 使用

1. **首頁**選擇要預覽的資訊頁。日期及時間可先在本機預覽。選取「連接設備」後，在瀏覽器授權指定的 NRF_EPD 設備。
2. 選取「同步」更新目前頁面的資料。「傳送」會以當刻時間重新生成畫面。設備回報欄依 AFE 的完成回覆更新。
3. **工作室**可選模板、拖曳或數值調整圖元、處理圖片、設定安全區及編譯位圖。控制台與墨水屏主題分開。
4. **自動化**可設定播放條件、停留與刷新週期、夜間模式與重連。網頁輪播在前景執行；AFE 本機有獨立排程。
5. **資料中心**管理位置、天氣與動態來源，以及 ICS、CSV、RSS 匯入。**設備**顯示相容性、面板校準、診斷及版本更新。

Web Bluetooth 需要 HTTPS 或 localhost 及相容瀏覽器。定位與自動傳送可獨立開關。備份設定檔可能包含使用者填寫的資料。

## 本機開發

```sh
python3 -m http.server 8080
node --test tests/*.test.mjs
node firmware/tests/studio-unit.js
python3 -m pip install Pillow playwright zxing-cpp
python3 -m playwright install chromium
python3 tests/browser.py
python3 firmware/tests/studio.py
```

根目錄可由靜態伺服器直接提供，在 `http://localhost:8080/` 開啟。日常編輯與離線預覽無需 Worker 憑證。 [部署與回退](docs/DEPLOYMENT.md)

## 工程文件

- [審計及舊版執行路徑](docs/AUDIT.md) · [系統架構](docs/ARCHITECTURE.md) · [裝置配置](docs/DEVICE_PROFILE.md)
- [BLE 及位圖協議](docs/BLE_PROTOCOL.md) · [資料來源與測試](docs/DATA_SOURCES.md)
- [韌體整合](docs/FIRMWARE_INTEGRATION.md) · [AFE 原始碼與開發流程](firmware/README.md)
- [測試報告及實機清單](docs/TEST_REPORT.md) · [已知限制](docs/KNOWN_ISSUES.md)
