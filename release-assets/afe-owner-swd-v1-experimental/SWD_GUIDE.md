# AFE Lite nRF52811 自有 SWD 與 Secure DFU

這是 **已構建及離線驗證的實驗樣機映像**。配套檔是完整 Flash HEX、Flash BIN、S112、Bootloader、Settings、AFE App、配套簽署 OTA、公開金鑰與 SHA256SUMS。樣機仍須實際核對晶片、板版並完成首次開機與更新驗收。

## 既有 OTA 路徑

EPD-nRF5 v1.9 固定在 `eba22468c44e089d19d51c56cfebb6730cf359b1`。GitHub 發布的二進位 assets 為空。建包腳本的參考設定是 hardware version 52、S112 7.3.0 FWID `0x126`、DFU application version 25、nRF52811 192 KiB。參考映像的 Bootloader 起點為 `0x29000`。實機 GATT `0x19` 和 nRF5DFU 可核對應用協議。既有樣機的 Bootloader 二進位、簽章行為、信任公鑰與授權簽署者仍待證實。上游公開私鑰和參考原始碼所載公鑰匹配，無法建立這台設備的授權簽署途徑。 [v1.9 發布頁](https://github.com/tsl0922/EPD-nRF5/releases/tag/v1.9) · [v1.9 OTA 建構流程](https://github.com/tsl0922/EPD-nRF5/blob/v1.9/tools/make-ota-nrf52.bat)

## 自有 Bootloader 與分區

自有 Bootloader 使用 Nordic 官方 nRF5 SDK 17.1.0 的簽章實作及獨立 ECDSA P‑256 公鑰。Bootloader 驗證 DAT 以及開機時的 App、S112，僅接受同一信任鏈的 Application-only 更新及遞增 DFU 版本。以 Nordic SDK 的 nRF52811/S112 工程作編譯骨架。GPIO、LED、DFU 按鍵和低頻時鐘設定均另核對。DFU 入口採既有 Buttonless App 的 GPREGRET，Bootloader 的預設廣播名為 `AFE-DFU`。

| 區域 | Flash 位址 | 大小 |
|---|---|---:|
| MBR 與 S112 7.3.0 | `0x00000–0x18FFF` | 100 KiB |
| AFE Lite App 及單銀行 DFU | `0x19000–0x26FFF` | 56 KiB |
| FDS，含一頁資料和一頁 GC | `0x27000–0x28FFF` | 8 KiB |
| Owner Secure DFU Bootloader | `0x29000–0x2DFFF` | 20 KiB |
| MBR parameters／Settings 備份 | `0x2E000–0x2EFFF` | 4 KiB |
| Bootloader Settings v2 | `0x2F000–0x2FFFF` | 4 KiB |

AFE App 的 RAM 起點為 `0x200022D8`，Bootloader 的 RAM 起點為 `0x200022C8`，兩者的 RAM 頂皆為 `0x20006000`。Bootloader 沿用官方 S112 連線配置。App 與 Bootloader 均使用內部低頻 RC 時鐘、RC interval 16、temperature calibration interval 2、500 ppm。PCB 的低頻晶振裝配情形待實機確認，此構建無須假定板上有低頻晶振。

完整 HEX 使用 MBR Flash 字 `0xFF8` 指向 Bootloader、`0xFFC` 指向 MBR parameters。Nordic MBR 優先取用這兩個 Flash 字。各輸出 HEX 的可寫地址均在內部 Flash 內。完整映像覆蓋 192 KiB，包括 FDS 的空白頁。首次 SWD 會替換既有韌體和設定。 [Nordic MBR 介面](https://docs.nordicsemi.com/bundle/s112_v7.3.0_api/page/group__nrf__mbr__api.html)

出廠 settings 的 DFU application version 為 **27**，配套 OTA ZIP 為 **28**，hardware version 為自有配置 `0x0AFE2811`，S112 FWID 為 `0x126`。GATT application version 仍為 `0x1B`。這個 OTA 僅用於已安裝本組自有 Bootloader 的設備。

## SWD 首次燒錄

### 核對設備與檔案

1. 以標配電池或穩定板端電源供電。在實板確認 SWDIO、SWCLK、GND、VTref 和探針的邏輯電壓。用探針的 VTref 量測板端電位。確認 GATT 配置 `1413060504030202FF12070000` 與該板的 SSD1619 接線。Bootloader 本身使用零個板載 LED 或按鍵。
2. 讀取 FICR `0x10000010` 起的 page size 與 page count，應為 `0x1000`、`0x30`。讀取 `0x10000100` 起的 PART、VARIANT、PACKAGE、RAM、FLASH，PART 應為 `0x52811`，RAM 為 `0x18`，FLASH 為 `0xC0`。板上解像度、SSD1619 控制器和 13-byte 參考配置是另外的板版核對項目。
3. 於解壓目錄執行 `sha256sum -c SHA256SUMS`。確認 `manifest.json` 的 owner 公鑰指紋和將來簽署更新的私鑰對應。選用 **AFE-Lite-nRF52811-Owner-SWD.hex** 首次燒錄。BIN 可供支援 raw binary 的工具在地址 0 進行同樣燒錄。
4. 讀取失敗、保護狀態阻止可讀 SWD 或 FICR 不符時停止。以下使用正常可讀 SWD 並選用按頁擦寫。DAPLink 探針的拖放磁碟取決於其機板配置，使用 CMSIS‑DAP 介面與明確的 nRF52 target。

參考配置的屏幕連線為 MOSI P0.20、SCLK P0.19、CS P0.06、DC P0.05、RST P0.04、BUSY P0.03、BS P0.02。LED 為 P0.18，EN 為 P0.07，`wake=0xFF`，SSD1619 BWR 型號 ID 為 `0x02`。這些資料取自現有 GATT 和 EPD 配置，並用同一套 AFE Lite App 代碼渲染及傳圖。

### SEGGER J-Link

使用 Nordic nRF Command Line Tools 與相容的 SEGGER J-Link。只接一台目標，或依 `nrfjprog --ids` 的輸出，為每個命令指定同一探針 `--snr`。

```sh
nrfjprog --family NRF52 --memrd 0x10000010 --n 8
nrfjprog --family NRF52 --memrd 0x10000100 --n 20
```

核對上述讀值後再執行寫入和驗證。

```sh
nrfjprog --family NRF52 --program AFE-Lite-nRF52811-Owner-SWD.hex --sectorerase --verify
nrfjprog --family NRF52 --reset
```

### DAPLink（CMSIS‑DAP）

使用支援 nRF52811 的 OpenOCD 0.12 或更新版本。以 CMSIS‑DAP 探針配合 `target/nrf52.cfg` 讀取並核對 FICR，再執行完整檔案燒錄。

```sh
openocd -f interface/cmsis-dap.cfg -f target/nrf52.cfg \
  -c 'adapter speed 1000' -c 'init' -c 'reset halt' \
  -c 'mdw 0x10000010 2' -c 'mdw 0x10000100 5' -c 'shutdown'
```

```sh
openocd -f interface/cmsis-dap.cfg -f target/nrf52.cfg \
  -c 'adapter speed 1000' -c 'program AFE-Lite-nRF52811-Owner-SWD.hex verify reset exit'
```

## 首次開機及 iPhone OTA

1. SWD 驗證後重新上電，用 Studio 確認 EPD GATT `0x1B`、AFE 能力、13-byte 配置與 SSD1619 圖像。待顯示完成，先傳一次黑白紅測試畫面，並驗證時間同步、三種配色、天氣快取及五分鐘自主刷新。關閉手機應用、斷開藍牙後再觀察輪播。
2. 初次更新時核對本組 **AFE-Lite-nRF52811-Owner-OTA.zip** 的 SHA‑256。確定設備已啟動自有 Bootloader 配套 App，先停止 Studio 傳輸並斷線。以 iPhone 的 **nRF Connect for Mobile** 或 **nRF Device Firmware Update** 選用本組 ZIP。待 Nordic 工具完成後重新掃描設備並重做上述功能驗收。若有錯誤，保存階段、ZIP SHA‑256 和完整 DFU 紀錄。
3. 往後每次使用同一對應的簽署私鑰產生 Application-only ZIP。DFU application version 須大於設備目前的 DFU settings 版本。由 28 起算，下一個版本可選 29。板版未變及金鑰未換時，後續版本循藍牙更新。

## 重現及簽署

構建使用 ARM GCC 12.2.1、GNU binutils、make、Git、Python 3.11+、`cryptography`、Nordic nRF5 SDK 17.1.0 官方 ZIP 與 Linux Nordic pc-nrfutil 6.1.7。兩份 Nordic 下載檔均以 SHA‑256 鎖定。軟件 ECDSA 使用 Git 上固定的 micro-ecc v2.0 commit。S112 7.3.0 從固定的 upstream 參考來源取得，再核對 HEX SHA‑256 和 FWID。pc-nrfutil 使用 `NRF52810` 的 192 KiB settings 版面選項，Bootloader 和 App 都實際以 nRF52811 編譯。

請在 repository 外的私人目錄建立並保存私鑰。第一次建立後保存同一份，供後續 OTA 使用。構建產物含公開金鑰和指紋。生成私鑰的命令會拒絕覆蓋現存檔案。

```sh
mkdir -m 700 -p ~/afe-owner-keys
python3 firmware/ota/owner_swd.py generate-key ~/afe-owner-keys/nrf52811.pem

python3 firmware/ota/owner_swd.py build \
  --sdk-zip /path/to/nRF5_SDK_17.1.0_ddde560.zip --nrfutil /path/to/nrfutil-linux \
  --signing-key ~/afe-owner-keys/nrf52811.pem --output firmware/build/owner-factory

python3 firmware/ota/owner_swd.py verify firmware/build/owner-factory

python3 firmware/ota/owner_swd.py ota \
  --factory firmware/build/owner-factory --nrfutil /path/to/nrfutil-linux \
  --installed-version 28 --dfu-version 29 --signing-key ~/afe-owner-keys/nrf52811.pem --output firmware/build/owner-ota-29
```

[官方 Nordic nRF5 SDK 17.1.0](https://developer.nordicsemi.com/nRF5_SDK/nRF5_SDK_v17.x.x/nRF5_SDK_17.1.0_ddde560.zip) · [官方 pc-nrfutil 6.1.7](https://github.com/NordicSemiconductor/pc-nrfutil/releases/tag/v6.1.7)
