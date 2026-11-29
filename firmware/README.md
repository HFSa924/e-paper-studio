# Autonomous Firmware Engine V0.1.0 · nRF52811 研究版

Studio 可把校時、顯示設定和一筆天氣模型資料經 BLE 同步至設備。AFE 透過 RTC、FDS、原生七段字和三色分帶輸出運作。預設完整刷新下限為 5 分鐘，1 分鐘需明確選用實驗策略。賣家標示 nRF52811、1100 mAh 及 Type-C 充電。實機型號、分區和恢復途徑待核實。

Studio 增補版加入八種抖動 A/B、原生像素與氣象分級比較、位圖編譯器、變數模板和受限開發工具。這些入口與原本的「設備」及「自訂圖片」共用預覽及傳輸流程。硬件欄位、編碼、權限和驗收方式見 [開發增補](docs/DEVELOPMENT_ADDENDUM.md)。

### 取得與重現

需要 Git、POSIX shell、patch、tar、C11 編譯器、Python 3 和 Pillow。從 Studio repository 的 firmware 目錄執行：

```sh
./build.sh
python3 compile_arm.py
node tests/studio-unit.js
python3 tests/studio.py
```

第一步展開固定 commit 的 Nordic / GUI 原始碼，覆蓋 device 與 core，套用 sdk-config.patch，執行主機測試與十張 PNG 的基準比較。下載版附 vendor 原始碼，可離線執行。第二步需要 PATH 中的 arm-none-eabi-gcc、binutils、newlib-nano（本次 GCC 12.2.1）。它從 Keil manifest 取得 sources/includes/defines，以對應 GNU startup 和 linker 產生 build/arm/research.elf 及 research.map，檢查 LOAD sections / RAM 預算並產生 docs/MEMORY_BUDGET.md。第三步使用 Node 驗證 Studio 編解碼。Chromium 測試需 Python Playwright，並可選用 zxing-cpp 驗證實際匯出的 QR。測試透過模擬 GATT 操作真實 Studio 頁面。build 是可再生的暫存目錄。

### 使用研究版 Studio 的同步流程

從本機 localhost 或 HTTPS 開啟 Studio。在裝置控制區探索 GATT 能力；已識別 AFE 時解鎖自主模式控制。選取主題、刷新間隔、夜間或輪播選項，按「保存設定及同步」，等候設備 FDS ACK，再用「自主資訊時鐘」同步時間並啟動。傳輸資料源為 Open-Meteo 模型。BLE 斷開後由 MCU 維持時間；重新上電會載入設定並要求校時。可透過原生日曆 / 時鐘按鈕退出 INFO，或使用原有圖片傳輸。原有 Web 圖片排程仍然是手機功能。

### 程式與證據

|位置|內容|
|---|---|
|device/|相對固定上游的實際修改原始碼，保留檔頭與原路徑|
|core/|RTC rollover、持久記錄格式、刷新間隔、頁面選擇、模擬儲存 journal、RLE decoder|
|emulator.c、preview.py、previews/|同一個 C DrawGUI 的分帶 callback、PNG 編碼及輸出。雷達走獨立 C RLE 解碼器，輸入是標明 synthetic 的快取測試圖。|
|tests/|實際 FDS 介面的 Mock、掉電、CRC、排程、模擬 GATT、PNG 基準|
|docs/|上游與硬件研究、記憶體實測連結結果、協議、功耗模型及實機驗收表|
|../afe.js、../index.html、../sw.js|現有 Studio 頁面的增量式管理、ACK、舊韌體 fallback 及離線 shell|

|里程碑|狀態|
|---|---|
|M0|上游、候選 layout、三個公開 fork、DFU / 恢復已研究。Hardware-tested 待驗。|
|M1|Implemented、Compiled（nRF52811 ELF）、Emulator-tested。原生 INFO 三主題、RTC、整分鐘觸發及刷新限頻。|
|M2|Implemented、Compiled、Unit-tested。兩代 CRC32 FDS 設定 / 天氣記錄、開機還原、斷電時間無效。真實 Flash 斷電待驗。|
|M3 / M4|部分 Implemented、Compiled、Emulator-tested。固定 20-byte weather/config 同步、夜間及三頁輪播。|
|M5|Experimental。已測逐行解壓與實際 PNG。硬件配置圖像 quota 0。|
|M6|BUSY 鎖定、時間間隔、摘要去重及 full 嘗試統計已編譯。局刷、波形及壽命 Hardware-tested 均待確認。|

上游固定為 tsl0922/EPD-nRF5 7e3196193997bd6a4644610c41d54a76eff88760，開發自 HFSa924/e-paper-studio 9d08521f0eaa57335069098df654e75655a4ef25。上游授權見 LICENSE.upstream，Nordic SDK、Adafruit 與字型保留各自授權，新增字型子集見 docs/FONT_LICENSE。詳見 CHANGELOG.md 與 KNOWN_LIMITATIONS.md。
