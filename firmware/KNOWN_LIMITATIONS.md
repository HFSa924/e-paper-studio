# V0.1.1 驗證界線

- 實機已觀察到 0x19 的 FE59／Buttonless Without Bonds 入口。已安裝 Bootloader 的信任公鑰、SoftDevice、Flash 分區、實際原廠映像及回退仍無足夠證據，發布為 Blocked。 [OTA 相容性](docs/FIRMWARE_COMPATIBILITY.md)
- 所有顯示品質、功耗、RTC 漂移、真正的 SPI / BUSY 時長、長期殘影、外置 RTC / Flash、充電狀態及實機 OTA 皆未驗證。研究型 ELF 經連結；尚未在 MCU 上執行。
- 已實作 RTC epoch、分鐘 offset、12/24 小時、星期、原生農曆 / 節氣、ISO 週計算。RTC 每次取樣須短於一次完整的 24-bit wrap。完全失電後時間無效；軟重啟亦保守要求同步。未實作提前準備畫面、漂移校正、實體完成誤差百分位或光學完成判斷。
- AFE lifetime 計數從本次開機開始；無跨掉電終身磨耗計數。局刷始終停用；維護刷新沒有經面板驗證的專屬波形。低電壓 / 溫度閾值預設未校準。使用者直接選的上游 clock、picture 與 raw commands 沿用 legacy 行為，自主限頻適用於 INFO 與其本地輪播。
- 一筆快照存主題、排程、天氣模型時間及 TTL；以原有 FDS mode 作開機頁面。尚缺完整 forecast、日程、紀念日、地名資產、可調 widget layout、safe margins / morphology、授權、跨 MTU 大交易、逐項 storage manager、AFE factory reset、完整設備狀態頁與 watchdog 歷史。預覽中的 HK 是固定 fixture，並非真機 GPS。
- 實機可透過 INFO 啟動、legacy 模式退出，月曆 / 天氣由輪播選擇。狀態頁、快取雷達的預覽已渲染；這兩頁沒有佔用裝置 playlist 項目。12/24 顯示、Night 及每日策略以帶電 RTC 為準，不處理地區夏令時規則，自動改 offset 需要新同步。
- 實機不宣告 bitmap 上傳。壓縮比不能保證資料能放入儲存空間；未識別外置 Flash CS、電壓及規格。已留出設定、GC、bootloader、settings 空間。不同 linker 或工具鏈會改變餘量。
- 交易 ACK 描述 Flash 提交，與屏幕狀態分開。診斷是最後操作時長與嘗試計數。保護跳過、溫度拒絕、BUSY timeout 及實體顯示完成尚未形成完整逐階段事件協議。需測試 BLE 背壓、重連、SDK 事件排程和板上電源時序。
- 72 小時是模擬時間，涵蓋 RTC wrap、計時、輪播與慢 BUSY。PNG 以固定時間及合成資料產生，結果不代表墨水材質、刷新波形或實機測試通過。
- 增補版的照片抖動、一般 JSON 模板和 QR 編碼均在 Studio。設備端自主版面仍是編譯內的資訊時鐘、月曆與天氣。Factory reset 的範圍依 Legacy 或 AFE 設備而定，AFE 用原子設定交易恢復顯示與快取預設。
- 已以兩種模擬 GATT 路徑測試批次、CRC 拒絕、錯誤恢復及受限操作。實機手機／小程序所用的 ACK 行為、可持續吞吐、0x44／0x45 BUSY 時序、實屏 QR 可讀性和記憶體高水位仍待驗收。
