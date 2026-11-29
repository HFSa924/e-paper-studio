# 編譯與恢復相容性

本次編譯的目標是賣家標示的 nRF52811。板級相容及任何寫入均為 Blocked。研究 ELF 只供分析 linker 與反組譯。

|上游應用工程|SDK / stack|上游 application linker|上游 DFU|
|---|---|---|---|
|Keil/EPD-nRF52.uvprojx，nRF52811_xxAA|17.1.0_ddde560，S112 7.3.0，BLE API 7|SDK/17.1.0_ddde560/gcc_nrf52.ld，起點 0x19000，RAM 0x200022d8|tools/make-ota-nrf52.bat 使用 hardware version 52、SD requirement 0x126、application version 0x19|
|Keil/EPD-nRF51.uvprojx，nRF51822_xxAA|12.3.0_d7731ad，S130 2.0.1|SDK/12.3.0_d7731ad/gcc_nrf51.ld，起點 0x1b000，RAM 0x20001ff8|tools/make-ota-nrf51.bat 使用 hardware version 51、SD requirement 0x87；非本次 AFE 編譯驗證目標|

官方工程包括獨立的 DFU-nRF52 工程、已編譯 bootloader、SoftDevice 和 bootloader settings 生成流程。Nordic Secure DFU application ZIP 包含 manifest、應用映像及經簽名的 init packet；驗證依賴實際 bootloader 的公鑰、版本策略、SD requirement 及可用更新空間。repo 發布簽名材料的事實不能證明賣家 bootloader 接受該 key，也不足以建立可信的發行身份。USB Type-C 僅確認可充電。

啟用 bootloader 的候選 Flash layout、上游 HEX 實際資料量及研究 ELF 見 MEMORY_BUDGET.md。FDS 根據 BOOTLOADER_ADDRESS 計算尾端。空 UICR、不同 bootloader 起點、DFU app-data reserve 與不同 SoftDevice 都會改變相容條件。可執行映像能放入單一 application 區域，不保證 dual-bank OTA 可用。

## 發布關卡

- [ ] 使用 HARDWARE_DISCOVERY.md 的唯讀流程識別晶片、容量、APPROTECT、供電、GPIO、面板與可用儲存器。
- [ ] 核對 MBR、S112 版本及實機 SoftDevice RAM 要求，核對 UICR、bootloader 起點、settings、FDS、DFU reserve 與可信公鑰。
- [ ] 在獨立、同 revision 的可恢復樣機確認原廠映像與還原途徑。備份受讀保護、缺少原廠套件、金鑰不符或恢復路徑不可信時，發布維持 Blocked。
- [ ] 確認可選應用更新只觸及授權分區、舊配置遷移及回退。回退到 0x19 前應先以 AFE 選回原生日曆或時鐘；舊版不認識 mode 3。舊 FDS hardware config 格式仍為 13 bytes。
- [ ] 另行取得實機測試授權後才進入清單中的實機驗收。工作區未進行裝置寫入、mass erase、UICR 更新、保護解鎖、LUT 實驗或 DFU 發布打包。
