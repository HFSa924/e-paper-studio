# 實機驗收記錄（全數待測）

先完成 FIRMWARE_COMPATIBILITY.md 的發布關卡。每次記錄 board revision、面板排線、韌體 git hash、電源、溫度、韌體策略及量測設備。

- [ ] 以唯讀紀錄核對型號、RAM、分區、保護、原機 bootloader 與恢復能力。
- [ ] 驗證舊版 Studio 與 0x19 圖片、原生時鐘、月曆；記錄新 Studio 在舊機發出的所有指令。
- [ ] 在 AFE 啟動標準 5 分鐘資訊時鐘。關閉 Bluefy、斷開 BLE、移除網絡，同時記錄多個頁面切換、跨日、模型 TTL。
- [ ] 重啟、watchdog、受控掉電、低供電分別記錄 RESETREAS、顯示及 FDS 世代。設定保存，時間未知時顯示同步提示；斷 BLE 不會清除有效時間。
- [ ] 攔截 FDS 提交前、中、後的掉電；確認上個有效 record 可恢復、CRC 異常可回退。Flash 滿時不得覆寫硬件 pin config。
- [ ] 以邏輯分析儀同步記錄 RTC 邊界、render start、SPI、activation、BUSY assertion/release、sleep；以攝影量測實際畫面穩定時間，計算 p50/p95/max、missed deadlines、RTC drift。BUSY 卡住時不得再次 activation。
- [ ] 量測 stack/heap 高水位，最大 MTU、GC、BLE 斷線重連、快速切換 page 及 flash 操作期間確認 watchdog 和 scheduler。
- [ ] 分別量測充電、USB 與電池供電，保存完整電流 trace、校準 VDD 和面板溫度，檢查保護策略及電池實際可用容量。
- [ ] 在批准的間隔下連續至少 72 小時。核對三色對比、邊緣淡化、紅色殘影、七段時鐘、星期日期及電壓。若需實驗一分鐘或局刷，先獨立確認面板規格、waveform 和壽命風險。

## 增補版

- [ ] 比較 13-byte GATT 設定與小程序 9-byte GPIO，核對 EN／LED 順序。用原版韌體驗證啟動與一張混色資料圖，對照兩個位面的 CRC。
- [ ] 量測 244 bytes、降級 MTU、逐包回應與 10 包 ACK 的吞吐及丟包。用測試版 MCU 回報對照 BLE 分包及上游 0x19。
- [ ] 在已核准的 AFE 測試板注入錯 CRC、掉包、斷線和 BUSY。確認 45 拒絕無效交易，原生排程恢復，重傳使用相同影像。
- [ ] 在實機上比較同圖八種方法及宋體／無襯線、各種原生格線。以實屏結果為命名預設註記來源。用獨立手機掃描實屏 QR 及 Wi-Fi QR。
