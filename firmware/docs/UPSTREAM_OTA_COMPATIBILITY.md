# EPD-nRF5 v1.9 與 AFE Lite OTA 相容性

**Experimental · 實機部署 Blocked。** 核對對象是用戶以 iPhone 觀察到的 `NRF_EPD_A2BB`，以及固定 commit `eba22468c44e089d19d51c56cfebb6730cf359b1` 的上游參考檔。兩份研究 ZIP 都包含實際 nRF52811 Cortex-M4 應用映像。套件僅供離線查驗，請勿將它們匯入 DFU 工具進行實機嘗試。

## 相符證據與仍待核實

|項目|證據與部署判定|
|---|---|
|應用及 GATT|實機讀出 EPD Service、命令 Write／Write Without Response／Notify、版本 `0x19`、FE59 與 Without Bonds。這些資料確定入口存在。|
|顯示配置|實機 `1413060504030202FF12070000` 的前 11 bytes 與 v1.9 的 `EPD_CFG_52811` 相同。最後兩 bytes 是顯示模式、每週首日。AFE Lite 在存有不同 GPIO 或 Driver ID 時停用面板及 AFE 能力回報。|
|實機晶片與面板|商品及設備紀錄指向 nRF52811、192 KiB Flash、24 KiB RAM、SSD1619 BWR。物理板版、FICR、面板標示、SoftDevice 和 UICR 仍待獨立核對。|
|Bootloader|參考 HEX 的最低 Flash 位址為 `0x29000`，有 18,588 bytes Flash 資料及 8 bytes UICR 資料。SHA-256 為 `8c3e1dcb7759e4d042b065999b6ac5dc95813cd213b57613edfb37b8b5492eed`。實機 HEX 或其可信雜湊仍缺失。|
|SoftDevice|上游 S112 7.3.0 HEX 資訊區讀出 FWID `0x126`。參考應用連結起點為 `0x19000`，RAM 起點為 `0x200022d8`。實機待驗證。|
|恢復|賣家已拒絕提供備份。v1.9 Release 有原始碼，GitHub Release API 的二進位 assets 為空。研究編譯的原版映像超出參考 App 分區，無法作為恢復套件。|

[固定 v1.9 原始碼](https://github.com/tsl0922/EPD-nRF5/tree/eba22468c44e089d19d51c56cfebb6730cf359b1) · [v1.9 Release](https://github.com/tsl0922/EPD-nRF5/releases/tag/v1.9) · [硬件探索](HARDWARE_DISCOVERY.md)

|GCC 12.2.1 量測|Upstream v1.9|AFE Lite|
|---|---:|---:|
|實際 App BIN|65,552 B|53,464 B|
|57,344 B 視窗內餘量|−8,208 B|3,880 B|
|與參考 FDS／Bootloader 重疊|8,192 B／16 B|0 B／0 B|
|4 KiB 對齊後所需 DFU 空間|69,632 B|57,344 B|
|參考分區的 app-only 銀行結論|單銀行也放不下|單銀行才放得下|

## 簽章與封裝驗證

- 原始碼中的 Nordic P-256 公鑰與上游公開材料所對應的公鑰一致。SPKI DER 的 SHA-256 為 `31f25affc1129339ba1a04ae5c000ba61a0cb34acd45e9b56f5dbea6ddf088bf`。在參考 Bootloader HEX 找不到該公鑰點的連續 64-byte 序列。此搜尋只能排除已檢查的編碼，無法識別 HEX 或實機的信任公鑰。
- 上游 `dfu/sdk_config.h` 設定要求簽署，v1.9 SDK 的 `nrf_dfu_validation_prevalidate()` 卻註解了 init 簽章驗證呼叫。參考 HEX 和實機是否來自這段程式碼均未證實。Bootloader 身分及實際簽章驗證是發布關卡。
- 官方 **Nordic pc-nrfutil 6.1.7** 生成的兩個 ZIP 各含 app-only manifest、一份 BIN 和一份 DAT。建構工具將 BIN 與 ARM ELF 的 LOAD segments 逐 byte 比對，查核 DAT 反序映像 SHA-256，並獨立驗證 init command 的 ECDSA P-256／SHA-256。完整檔案指紋、版本、容量及簽章結果在 `analysis.json`。
- 研究 ZIP 用當次產生的測試金鑰簽署，並使用刻意避開參考目標的硬件版本及 FWID。上游參考目標是 52／`0x126`。輸出只包含測試公鑰。`debug` 關閉，啟動驗證欄位是 CRC。此離線結果無法證明任何設備接受套件。

[DFU 設定及預檢源碼](https://github.com/tsl0922/EPD-nRF5/blob/v1.9/SDK/17.1.0_ddde560/components/libraries/bootloader/dfu/nrf_dfu_validation.c) · [Nordic pc-nrfutil](https://github.com/NordicSemiconductor/pc-nrfutil/releases/tag/v6.1.7)

## Init packet、單銀行與降級

- 掃描與讀取應用模式的 GATT service 是本階段可做的查核。進入 Buttonless DFU 會切換運作模式。接受 init execute 時，SDK 會進一步選擇存放區，在落回單銀行的路徑中可先令舊 App 的 bank 0 失效並更新 DFU settings。後續建立第一個 data object 時可擦除應用頁，當時仍未接收第一批映像資料。切換 DFU 或讓 Bootloader 試收 init 都不能作為目前這塊板的相容性查核。
- 參考 `NRF_DFU_APP_DATA_AREA_SIZE` 為 8,192 bytes，App 與 DFU 共用 `0x19000–0x26FFF`。FDS 位於 `0x27000–0x28FFF`，兩頁中一頁供 GC。AFE Lite 可落於此 App 視窗，分頁後的大小與雙銀行門檻見構建的 `MEMORY_BUDGET.md`。安裝前需驗證實機保留同一 FDS 範圍及中斷恢復。
- v1.9 原始設定啟用降級保護，允許相同 DFU application version，並允許空間不足時落回單銀行。實機的 Bootloader settings 版本不能由 GATT `0x19` 推知。若實機沿用參考規則，DFU app version 27 升級後不能用原樣 version 25 的套件降級。恢復映像需要可信簽署和正向、回程、斷電三項樣機驗證。
- AFE Lite 延續 13-byte 舊 GPIO 設定格式，版本化天氣和樣式資料使用獨立 FDS 記錄。舊 v1.9 只能渲染日曆及原生時鐘。樣機驗收要涵蓋保留 AFE 自主模式設定後回到原版的情況。

[上游 DFU 銀行分配](https://github.com/tsl0922/EPD-nRF5/blob/v1.9/SDK/17.1.0_ddde560/components/libraries/bootloader/dfu/nrf_dfu_utils.c) · [上游 DFU 寫入流程](https://github.com/tsl0922/EPD-nRF5/blob/v1.9/SDK/17.1.0_ddde560/components/libraries/bootloader/dfu/nrf_dfu_req_handler.c) · [iPhone 與恢復](OTA_IPHONE_AND_RECOVERY.md)

## 構建與面板差異

Upstream 候選使用 v1.9 未改動的 C 來源。GNU 工具鏈替換 Keil 專用 SDK startup 與 syscall 入口。兩個候選移除會在 SDK 啟動時改寫 UICR 的 Keil DK 模擬及 Pin Reset 配置巨集。Upstream 路徑用上游 GCC linker 視窗取得完整映像並分析超界。AFE Lite 在 `0x27000` 強制截斷，僅連結 SSD1619 BWR。舊版 SSD1619 RAM 命令、`0xF7` 全刷、BUSY 等候及睡眠保留。Lite 限制刷新間隔為至少 5 分鐘，實機壽命、耗電及顯示仍待樣機測試。

AFE Lite 能力協議沿用 AFE 1，保留 v1.9 及新版 `0x30` 分片，提供 RTC、原生資訊時鐘、日曆、天氣快取、Flash 設定及離線輪播。既有 FDS 圖片模式會保留，完成 AFE 校時或選擇自主模式後才開始資訊時鐘。完全斷電後等待時間同步。所有回退及顯示承諾以實機驗收為準。

[實機驗收清單](HARDWARE_ACCEPTANCE.md) · [建構說明](OTA_BUILD.md)
