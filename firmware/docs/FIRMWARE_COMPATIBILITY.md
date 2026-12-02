# AFE V0.1.1 編譯與恢復相容性

**發布狀態為 Blocked。** 用戶提供的 iPhone nRF Connect 實機讀取已確認 `FE59` 及 Buttonless DFU Without Bonds。它辨識的是舊應用程式的 DFU 入口。已安裝 Bootloader 的信任公鑰、SoftDevice、分區、版本規則與中斷後恢復仍需獨立證據。研究 ELF 供分析與回歸。

v1.9 與 AFE Lite 的分析另包含實際 ARM BIN、app-only 封裝、上游 init 簽章檢查缺口及單銀行風險。賣家已拒絕提供恢復套件。 [v1.9 OTA 相容性與簽章](UPSTREAM_OTA_COMPATIBILITY.md)

|上游應用工程|SDK / stack|上游 application linker|上游 DFU|
|---|---|---|---|
|Keil/EPD-nRF52.uvprojx，nRF52811_xxAA|17.1.0_ddde560，S112 7.3.0，BLE API 7|SDK/17.1.0_ddde560/gcc_nrf52.ld，起點 0x19000，RAM 0x200022d8|tools/make-ota-nrf52.bat 使用 hardware version 52、SD requirement 0x126、application version 0x19|
|Keil/EPD-nRF51.uvprojx，nRF51822_xxAA|12.3.0_d7731ad，S130 2.0.1|SDK/12.3.0_d7731ad/gcc_nrf51.ld，起點 0x1b000，RAM 0x20001ff8|tools/make-ota-nrf51.bat 使用 hardware version 51、SD requirement 0x87；非本次 AFE 編譯驗證目標|

## 上游 v1.9 與原廠恢復

- [上游 v1.9 Release](https://github.com/tsl0922/EPD-nRF5/releases/tag/v1.9) 指向 `eba22468c44e089d19d51c56cfebb6730cf359b1`。GitHub Release API 的 `assets` 為空，來源壓縮包是原始碼。該 tag 沒有提交 application／OTA 二進位；當期 `.github/workflows/build.yml` 只配置應用 HEX、SoftDevice HEX 及 emulator，nRF52 工作流程還引用舊的 S112 7.2.0 檔名。查核時未找到該 revision 可下載的已簽署 OTA。
- [v1.9 make-ota-nrf52.bat](https://github.com/tsl0922/EPD-nRF5/blob/v1.9/tools/make-ota-nrf52.bat) 為 Keil 的建包配方。它建立 app-only ZIP，`hw_version=52`、`sd_req=0x126`、`fw_version=0x19`。該腳本另外可生成 family NRF52810、bootloader version 1、settings version 1 的 settings HEX 並合併 full HEX。這兩個產物屬原參考工程，無線更新只用經驗證的 app-only ZIP。
- [v1.9 DFU 工程](https://github.com/tsl0922/EPD-nRF5/blob/v1.9/Keil/DFU-nRF52.uvprojx) 使用 SDK 17.1.0；bootloader 配方和 S112 參考 HEX 同時位於 tag。S112 7.3.0 HEX 解析至 `0x18F13`，映像資訊處的 FWID 為 `0x0126`。參考 Bootloader HEX 的首個 Flash 位址是 `0x29000`。庫內的公開簽署材料缺少設備身分及恢復來源證據。Reference 公鑰與現成 Bootloader HEX 也未建立可追溯的金鑰綁定。這些參考只用於研究。
- 恢復能力待有權限的維護者取得同 PCB／Bootloader revision 的可信映像、公開金鑰指紋及恢復步驟。通用上游 v1.9 專案與相同的 GATT 版本號無法識別賣家的應用映像。

## Secure DFU 的驗證與版本

Nordic init packet 包含應用程式版本、硬件版本、SoftDevice FWID、應用大小及反序的 SHA-256。P-256 簽章覆蓋 init command，Bootloader 以內建的信任公鑰驗證。Without Bonds 描述連線授權方式，韌體簽章仍由 Bootloader 判定。Bootloader 可另要求每次啟動驗證應用簽章。 [Nordic 驗證規格](https://docs.nordicsemi.com/r/bundle/nrf5_sdk_v17.1.0/page/lib_bootloader_dfu_validation.html)

上游 `dfu/sdk_config.h` 設定硬件版本 52、啟用降級保護、准許同一應用版本、允許空間不足時回落單銀行、保留 8,192 bytes 應用資料。設定宣告要求更新簽章，v1.9 的 `nrf_dfu_validation_prevalidate()` 中驗證簽章的呼叫卻已註解。參考 HEX 和實機的執行行為未驗證。 [DFU 設定](https://github.com/tsl0922/EPD-nRF5/blob/v1.9/SDK/17.1.0_ddde560/dfu/sdk_config.h) · [v1.9 相容性報告](UPSTREAM_OTA_COMPATIBILITY.md)

0x19 是已安裝 GATT 應用版本。實機 Bootloader settings 的 `app_version` 是另一項數值。AFE V0.1.1 研究編譯回報 GATT 0x1B，AFE 同步協議仍為 1。若實機沿用上游降級保護，且 AFE 的 DFU 版本高於 25，原封的 `fw_version=25` ZIP 會被拒絕。可行候選是由已獲授權的信任簽署者將**同一份已確認的原廠應用**用符合 Bootloader 政策的 DFU 版本簽署，再在相同硬件驗證。原廠應用的 GATT 回報仍可保持 0x19。

## 分區、銀行與 FDS

|上游候選區段|Flash 範圍|
|---|---|
|MBR 與 S112|0x00000–0x18FFF|
|應用及 DFU 暫存共用區|0x19000–0x26FFF（57,344 bytes）|
|FDS，2 × 4 KiB 頁|0x27000–0x28FFF|
|Bootloader|0x29000–0x2DFFF|
|MBR 參數／settings 備份|0x2E000–0x2EFFF|
|DFU settings|0x2F000–0x2FFFF|

以 `nrf_dfu_utils.c:nrf_dfu_bank1_start_addr()` 計算，雙銀行先從 app 起點加上已安裝 app 長度，再向上對齊 4 KiB。候選分區即使只保留舊應用的一頁，第二銀行也只剩 53,248 bytes。AFE 的研究映像超過此上限。若實機強制雙銀行，這個 layout 下不能升級。若實機回落單銀行，更新會先移除原有應用。傳輸中斷後的重進方式與相容恢復 ZIP 是必須先核實的條件。 [Nordic 銀行及中斷行為](https://docs.nordicsemi.com/r/bundle/nrf5_sdk_v17.1.0/page/lib_bootloader_dfu_banks.html) · [研究編譯預算](MEMORY_BUDGET.md)

原版 FDS 以 Bootloader 地址計算尾端，兩頁中一頁用於 GC。只有實機 DFU 保留區涵蓋相同頁面，設定才有保留條件。AFE 的追加記錄與舊硬件設定區分保存。若保留的舊格式設定含 AFE mode 3，原版 v1.9 `DrawGUI()` 只處理 mode 1／2，可能重繪成空白。可正常啟動 AFE 時先切回原生日曆或時鐘。若 AFE 已無法啟動，須驗證原廠恢復後仍可透過正常 EPD 控制選回 mode 1／2。兩條路徑都需要樣機測試。

## 發布關卡

- [ ] 取得同 revision 的供應商文件或唯讀紀錄，核對 FICR、PCB、供電、GPIO、面板及保護狀態。
- [ ] 核對 MBR、S112 版本及實機 SoftDevice RAM 要求，核對 UICR、bootloader 起點、settings、FDS、DFU reserve 與可信公鑰。
- [ ] 在獨立、同 revision 的可恢復樣機確認原廠映像與還原途徑。備份受讀保護、缺少原廠套件、金鑰不符或恢復路徑不可信時，發布維持 Blocked。
- [ ] 確認可選應用更新只觸及授權分區、舊配置遷移及回退。回退到 0x19 前應先以 AFE 選回原生日曆或時鐘；舊版不認識 mode 3。舊 FDS hardware config 格式仍為 13 bytes。
- [ ] 另行取得實機測試授權後才開始實機驗收。Experimental ZIP 僅供離線驗證。

[條件式構建與證據格式](OTA_BUILD.md) · [iPhone DFU 查核與恢復步驟](IOS_DFU_GUIDE.md)
