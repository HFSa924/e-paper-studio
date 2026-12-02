# NRF_EPD_A2BB 硬件識別

|證據|可得出的結論|
|---|---|
|賣家原商品說明（用戶提供）|主要研究目標 nRF52811，Cortex-M4 64 MHz、192 KiB Flash、24 KiB RAM；4.2 吋三色，1100 mAh 充電池、Type-C 充電。晶片絲印及 FICR 待核對。|
|Studio 實機紀錄|名稱 NRF_EPD_A2BB、400 × 300、黑白紅、版本 0x19、driver 0x02、曾傳送 244 bytes。該連線的長度不能套用到每次協商。|
|iPhone nRF Connect GATT 讀取（用戶提供）|完整 13 bytes 為 `14 13 06 05 04 03 02 02 FF 12 07 00 00`。與早前 `…07 01 00` 只差可變的 display mode，分別為圖片 0 與日曆 1。週首都是 0。|
|EPD/EPD_config.h epd_config_t|前 11 bytes 依序為 MOSI P0.20、SCLK P0.19、CS P0.06、DC P0.05、RST P0.04、BUSY P0.03、BS P0.02、model 0x02、wake FF、LED P0.18、EN P0.07。|
|iPhone nRF Connect GATT 服務（用戶提供）|EPD 服務 `62750001-D828-918D-FB46-B6C11C675AEC`，命令 `62750002-D828-918D-FB46-B6C11C675AEC` 為 Write、Write Without Response、Notify。版本 `62750003-D828-918D-FB46-B6C11C675AEC` 可 Read，讀到單 byte `19`（HEX）。Secure DFU 服務 `FE59` 下有 `8EC90003-F315-4F60-9FB8-838830DAEA50`（Write、Indicate）。|
|EPD/EPD_service.c EPD_CFG_52811、EPD/EPD_driver.h|前 11 bytes 與該 profile 相符，0x02 對應 SSD1619_420_BWR。面板排線料號及實際 IC 仍待識別。|
|docs/devices.md、Keil/EPD-nRF52.uvprojx|上游另有 52810、51822、51802 板例。工程帶 DEVELOP_IN_NRF52840 相容定義，但本次 CPU、MDK startup、linker、容量檢查均針對 52811。|

## 唯讀診斷

1. 先保存商品頁、版本選項、現有畫面、PCB 正反面及排線標記照片。若拆機有損電池或保固風險，先沿用外觀證據。分別記錄標準版與升級版 PCB revision、IC 雷雕及元件位置。
2. 用 GATT 瀏覽器列舉服務及 read 版本 characteristic 62750003-d828-918d-fb46-b6c11c675aec。讀取現有通知紀錄即可核對 13 bytes。Studio 連線初始化會送 0x01，嚴格唯讀檢查應直接使用 GATT 瀏覽器。
3. 確定 SWDIO、SWCLK、GND、VTref 及目標電壓後，選用不自動解鎖、不下載、不寫 reset 配置的除錯器讀取模式。核對 FICR INFO.PART、VARIANT、RAM、FLASH、CODEPAGESIZE、CODESIZE，記錄 UICR bootloader / MBR 地址和保護狀態。工具若要求 recover 或 erase 即停止。讀取受保護時不能推定內容。
4. 核對已識別晶片的 memory map，唯讀保存允許讀取的完整內部 Flash 及 UICR，兩次獨立讀取比較長度、SHA-256、向量表及區段。備份檔含使用者資料，留在本地。需另驗證相同硬件的可恢復路徑才能批准寫入。
5. 外置 SPI NOR 先靠絲印、BOM、電路連通性與電源軌確認獨立 CS、SCK、MOSI、MISO、共用總線擁有權。可被動觀察原版開機或圖片切換時的 SPI。上游清單只描述面板 SPI，沒有已證實的 Flash CS；禁止掃描未知 GPIO。確認器件及電氣條件後才評估其資料表的唯讀 JEDEC ID / SFDP 操作。讀回全 00 或 FF 不能證明無 Flash。
6. 核對是否有獨立 RTC、後備電源及低速晶振。完全斷電後目前 AFE 一律要求校時。RESETREAS 可指示 watchdog / software reset，單靠零值不能可靠區分所有 brownout 與首次上電。

無線方案優先向賣家核對實際 Bootloader／SoftDevice 版本、簽章公鑰指紋、有效的原廠恢復 ZIP 及版本規則。這些資料未列於 FE59 的 GATT 描述。 [DFU 相容性與證據](FIRMWARE_COMPATIBILITY.md) · [iPhone 唯讀操作](IOS_DFU_GUIDE.md)

## V0.3.3 小程序連線補充

實機畫面報告 NRF_EPD_A2BB、0x19、相容模式與「4.2 寸（三色，SSD1619）」選項。9-byte GPIO 字串 `141306050403020712` 的最後兩欄分別是 EN 0x07、LED 0x12。13-byte GATT 設定仍依上游 epd_config_t 順序解析。候選 profile 只保存在原始碼與唯讀解碼器，對應檔案已納入開機預設的編譯產生步驟。[硬件 Profile](../hardware_profiles/nrf52811-ssd1619-bwr.json) · [增補及欄位對照](DEVELOPMENT_ADDENDUM.md)
