# AFE Lite Experimental Direct OTA

**NRF_EPD_A2BB 目前為 Blocked。** 可接受樣機永久損壞的 Experimental 模式允許單銀行，原廠恢復 ZIP、原廠備份、Fallback、SWD 恢復及先前成功升級紀錄皆為選用。這塊設備的 App 模式已見 `0x19`、FE59 和 Buttonless Without Bonds。已安裝 Bootloader 的簽章實作、信任公鑰、SoftDevice 及實機分區仍待核實。

## 上游簽章、版本與分區證據

| 項目 | 固定 v1.9 參考 | NRF_EPD_A2BB |
|---|---|---|
| 原始碼 | EPD-nRF5 `eba22468c44e089d19d51c56cfebb6730cf359b1`，SDK 17.1.0 | Bootloader 來源待證 |
| Panel 與 Profile | nRF52811、400 × 300 SSD1619 BWR，前 11 bytes 符合 `1413060504030202FF12070000` | GATT 配置已取得。MCU 識別與面板仍待獨立核對 |
| DFU hardware version | 52 | 需核對已安裝 Bootloader |
| SoftDevice requirement | S112 7.3.0，參考 HEX 的 FWID 為 `0x126` | 待核對 |
| DFU application version | 上游建包配方 25。AFE Lite 構建目標 27（`0x1B`） | 需讀取或取得 DFU settings 的版本證據 |
| 分區 | App `0x19000–0x26FFF`，FDS `0x27000–0x28FFF`，Bootloader 從 `0x29000` 開始 | 需核對 App、FDS、Bootloader、MBR 及 settings |
| DFU type | Application-only，`debug=false`，boot validation 依實機規則 | 等待可信簽章和匹配 |

- 上游 `dfu/sdk_config.h` 宣告要求簽章，但 `nrf_dfu_validation_prevalidate()` 的簽章檢查呼叫已被註解，版本檢查仍有執行。這是固定 SDK 原始碼的結果。現成參考 HEX 及設備內的 Bootloader 二進位都需要獨立核實。 [配置定義](https://github.com/tsl0922/EPD-nRF5/blob/eba22468c44e089d19d51c56cfebb6730cf359b1/SDK/17.1.0_ddde560/dfu/sdk_config.h) · [驗證原始碼](https://github.com/tsl0922/EPD-nRF5/blob/eba22468c44e089d19d51c56cfebb6730cf359b1/SDK/17.1.0_ddde560/components/libraries/bootloader/dfu/nrf_dfu_validation.c#L531-L563)
- 從上游公開簽署材料衍生的 P‑256 SPKI SHA‑256 與 `dfu_public_key.c` 一致，為 `31f25affc1129339ba1a04ae5c000ba61a0cb34acd45e9b56f5dbea6ddf088bf`。參考 Bootloader HEX 未發現此公鑰點的連續 64-byte 序列。這項結果不足以確立任何實機信任關係。該私鑰已公開，Experimental 模式會拒絕該公鑰指紋。 [參考 HEX 與比對方法](UPSTREAM_OTA_COMPATIBILITY.md)
- 參考設定啟用 DFU application downgrade prevention，允許相同版本，空間不足時可落回單銀行。GATT 版本 byte 和 DFU settings 的 `app_version` 需分別核對。單銀行接受 init 後，舊 App 的 bank 0 可先被標為失效。建立資料物件也可在接收映像資料前擦除頁面。 [版本檢查](https://github.com/tsl0922/EPD-nRF5/blob/eba22468c44e089d19d51c56cfebb6730cf359b1/SDK/17.1.0_ddde560/components/libraries/bootloader/dfu/nrf_dfu_ver_validation.c) · [單銀行狀態更新](https://github.com/tsl0922/EPD-nRF5/blob/eba22468c44e089d19d51c56cfebb6730cf359b1/SDK/17.1.0_ddde560/components/libraries/bootloader/dfu/nrf_dfu_utils.c#L209-L215) · [Init settings 持久化](https://github.com/tsl0922/EPD-nRF5/blob/eba22468c44e089d19d51c56cfebb6730cf359b1/SDK/17.1.0_ddde560/components/libraries/bootloader/dfu/nrf_dfu_req_handler.c#L298-L321)

## 構建與 Experimental 審核

在 repository 根目錄使用 GNU Arm GCC 12.2.1、binutils、newlib、Python 3.11+ 和 `cryptography`。

```sh
python3 -B firmware/ota/direct_ota.py build --keep-elf --output firmware/build/direct-lab
(cd firmware/build/direct-lab && sha256sum -c SHA256SUMS)
```

`manifest.json` 記錄實際 ELF 和 App SHA‑256、參考 DFU 欄位、分區與簽章證據。GitHub Actions 會自動構建及上傳 manifest、記憶體圖、SHA256SUMS 及本指南。加 `--keep-elf` 可在本機保留分析用 ELF。

Experimental 審核需要由已授權且實機信任的簽署者提供此 **同一 ARM App** 的 Application-only ZIP 及其 SHA‑256。用已安裝 Bootloader 的可追溯資料填寫 `evidence.json` 中的 `board` 及 `bootloader`。`bootloader.signature_verification` 需有 `reference`、與 bootloader `sha256` 相同的 `bootloader_sha256`，以及證據支持的 `enforced: true`。可採用能綁定已安裝二進位的製造商或維護者文件、已核實的來源加二進位同一性或獲授權的唯讀審查。GATT 畫面、v1.9 通用配置或待猜測的欄位不足以建立這項證據。 [證據欄位](OTA_BUILD.md)

```sh
python3 -B firmware/ota/direct_ota.py prepare \
  --build firmware/build/direct-lab --evidence /path/to/device-evidence.json \
  --candidate /path/to/authorized-application.zip --candidate-sha256 "$AFE_SIGNED_ZIP_SHA256" \
  --public-key /path/to/installed-trust-public.pem --accept-permanent-loss \
  --output firmware/build/direct-verified
```

審核驗證 ZIP 內容、DAT 簽章與映像雜湊、BIN 與本機 ELF 同一性、版本及銀行容量。通過後保留簽署者的原始 ZIP 位元組並以 `AFE-Lite-nRF52811-SSD1619-DIRECT-OTA-EXPERIMENTAL.zip` 匯出。Manifest 保持 `hardwareTested: false`。此目錄適用於已核對的樣機，本次的 CI 不部署設備。

## iPhone 操作

目前 `NRF_EPD_A2BB` 的證據只足以在 **nRF Connect for Mobile** 的 Scanner 核對正常應用模式下的名稱、EPD 版本、配置與 FE59。保留截圖或診斷日誌。

以下流程只適用於已通過上述審核的套件及其對應樣機：

1. 在 Studio 停止自動傳圖及輪播，斷開與樣機的連線。讓樣機保持穩定供電，將通過審核的 ZIP 存到 iPhone「檔案」。先核對該 ZIP 的 SHA‑256、樣機配置及 manifest。
2. 開啟 **nRF Connect for Mobile** 的 Firmware Update 或 **nRF Device Firmware Update**，選取已核對的樣機和 ZIP。保留工具在前景，樣機與手機靠近並保持供電，等待 Nordic 工具報告完成。
3. 等待樣機重新廣播。重新連線後核對 GATT version `0x1B`、AFE 能力與配置前 11 bytes。確認此後 Studio 的「自主資訊時鐘」和「保存設定及同步」能收到設備回報。
4. 在 Studio 選擇淺色或深色與自主輪播，保存設定並同步時間／天氣，再按「自主資訊時鐘」。關閉手機應用並斷開藍牙，跨過至少一個五分鐘刷新間隔檢查本地時鐘或頁面更新。再核對重啟後的偏好、失電後等待校時、三色傳圖及 BUSY 行為。記錄樣機結果後才更新 `hardwareTested`。

[Nordic iPhone 使用手冊](https://nordicsemiconductor.github.io/IOS-nRF-Connect/assets/files/UserManual.pdf)

## 錯誤碼診斷

先保存 Nordic 原始日誌、出現錯誤的階段及 ZIP SHA‑256。iOS 的畫面文字或 SDK 組合錯誤編號可能不同，以下為 nRF5 SDK 17.1.0 的遠端結果。當基本結果為 `0x0B`，再查看 extended result。

| 結果 | 含義 | 核對項目 |
|---|---|---|
| 基本 `0x04`／擴展 `0x0D` | 空間不足 | 核對實機 App／FDS 分區、安裝映像大小和銀行政策 |
| 基本 `0x05`／擴展 `0x04` | 物件或 init 無效 | 核對裝置、原 ZIP、DAT 結構和簽署證據 |
| 擴展 `0x05` | DFU 版本限制 | 比對套件版本與實機 settings 及其同版規則 |
| 擴展 `0x06`／`0x07` | hardware version／FWID 不匹配 | 重新核對實機與 manifest；用經信任簽署者核准的套件 |
| 擴展 `0x08`／`0x0B` | 簽章缺失／簽章種類錯誤 | 由已授權簽署者核對 DAT、P‑256 及 Bootloader 信任 |
| 擴展 `0x0C` | 驗證失敗 | 核對原 ZIP、映像雜湊、簽章及傳輸是否中斷 |
| iPhone 等待逾時或斷線 | 設備狀態未明 | 保存日誌並檢查正常 App、DFU 廣播和供電。單銀行中斷後可只剩 Bootloader |

[基本錯誤原始碼](https://github.com/tsl0922/EPD-nRF5/blob/eba22468c44e089d19d51c56cfebb6730cf359b1/SDK/17.1.0_ddde560/components/libraries/bootloader/dfu/nrf_dfu_req_handler.h) · [擴展錯誤原始碼](https://github.com/tsl0922/EPD-nRF5/blob/eba22468c44e089d19d51c56cfebb6730cf359b1/SDK/17.1.0_ddde560/components/libraries/bootloader/dfu/nrf_dfu_handling_error.h)
