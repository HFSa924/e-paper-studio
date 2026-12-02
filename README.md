# E-Paper Studio V0.3.3

E-Paper Studio 是 400 × 300 黑白紅墨水屏的個人桌面資訊系統。網頁負責畫面編輯與資料同步。相容的 AFE 研究韌體可在 MCU 本地計時、顯示快取及輪播。原廠 EPD-nRF5 0x19 支援圖片傳輸和原生時鐘、日曆模式。

[開啟 Studio](https://hfsa924.github.io/e-paper-studio/) · [更新記錄](CHANGELOG.md) · [功能與驗證](docs/TEST_REPORT.md)

## 使用

1. 在**墨水屏工作台**選取版面、編輯和預覽。按「同步」更新資料，按「傳送」以當刻時間重繪及送出。首次使用時在瀏覽器授權指定的 NRF_EPD。
2. 按「加入輪播」把目前版面加到時間軸，也可從時間軸直接添加。設好總週期後拖曳排序，拉長段落或直接填分鐘數。同一版面可重複加入。
3. 可以保留剩餘時間，讓最後畫面顯示到下一輪，也可用「用末段填滿」。總時間超出時需要縮短段落或加長週期。網頁輪播在前景執行，傳送沿用設備刷新保護。
4. 向下展開資料、設備或進階設定，可管理定位、資料來源、校準、更新與備份。月曆、週曆及資訊時鐘的週列預設標示 2025–2027 年澳門公眾假期，月曆編輯區可查看名稱或關閉。
5. 在設備與維護開啟「韌體管理」，可唯讀探索 Secure DFU 入口、查核 OTA ZIP 指紋及匯出本機紀錄。原廠恢復與實際韌體發布仍待證明。 [iPhone 查核與恢復](firmware/docs/IOS_DFU_GUIDE.md)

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
