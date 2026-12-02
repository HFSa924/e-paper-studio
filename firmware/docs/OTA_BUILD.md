# AFE V0.1.1 構建與發布關卡

研究構建、實機樣本驗證與發布各有明確入口。當前隨附的 `firmware/ota/evidence.json` 為待查狀態。Studio 的發布清單也為空。

可犧牲樣機的單銀行流程可使用 Experimental Direct OTA。此模式的設備與簽章審核、目前狀態及 iPhone 步驟有獨立文件。 [Experimental Direct OTA](EXPERIMENTAL_DIRECT_OTA.md)

## v1.9 與 AFE Lite 研究 ZIP

從 repository 根目錄執行。使用 Debian 12 的 GNU Arm GCC 12.2.1、binutils 2.40、newlib 3.3.0、Git、patch、Python 3.11 以上及 `cryptography`。建構腳本核對 `v1.9` commit `eba22468c44e089d19d51c56cfebb6730cf359b1` 及官方 Nordic pc-nrfutil 6.1.7 Linux 發布檔 SHA-256。首次會在 `firmware/build/upstream-v19` 建立來源快取，也可用 `--upstream` 指向已有的 clone。

```sh
python3 -B firmware/ota/upstream_candidates.py build --nrfutil /path/to/nrfutil-linux --output firmware/build/ota-experimental
python3 -B firmware/ota/upstream_candidates.py verify firmware/build/ota-experimental
(cd firmware/build/ota-experimental && sha256sum -c SHA256SUMS)
```

輸出兩份名稱含 `EXPERIMENTAL` 的實際 App-only ZIP、測試公鑰、`analysis.json`、`candidates.json`、容量報告、相容性和恢復指南。官方打包工具輸出 BIN、DAT 及 manifest，獨立驗證器從 ELF LOAD 重建並核對 BIN。相同 ARM 工具與來源下用 `application_sha256` 比對構建；每次的新測試金鑰與 ZIP 時間會改變封裝雜湊。GitHub Actions 執行同一離線建構和回歸，產物位於該次 workflow 的 Artifacts。

研究封裝採用不同於參考 Bootloader 的硬件版本及 SoftDevice 需求，僅供離線檢查。Studio 的 `candidates.json` 對應所紀錄的那批檔案，其他構建以該次的 `SHA256SUMS` 核對。正式兼容性清單為 `catalog.json`。 [官方 Nordic pc-nrfutil 6.1.7](https://github.com/NordicSemiconductor/pc-nrfutil/releases/tag/v6.1.7) · [v1.9 簽章及 Flash 報告](UPSTREAM_OTA_COMPATIBILITY.md)

## 研究構建

從 repository 根目錄執行。需要 Git、POSIX shell、patch、C11 主機編譯器、Python 3.10+、Pillow、Arm GNU Toolchain 12.2.1 和 newlib-nano。構建使用固定的 EPD-nRF5 commit `7e3196193997bd6a4644610c41d54a76eff88760`，選取 Keil 的 `nRF52811_xxAA` 應用目標。若交叉工具鏈以獨立目錄安裝，可用 `AFE_ARM_C_INCLUDE_PATH` 和 `AFE_ARM_LIBRARY_PATH` 指定僅供 ARM 編譯使用的路徑。

```sh
python3 -B firmware/ota/release.py build
python3 -B firmware/ota/release.py report
python3 -B firmware/tests/ota.py
```

構建重新展開原始碼、生成硬件 Profile、套 SDK 修訂、執行 72 小時模擬與 FDS、BUSY、傳圖測試，然後連結研究 ELF 和 map。報告計算 ELF 的 SHA-256、Flash 載入映像雜湊、容量及雙銀行估算。新輸出留在 `firmware/build/`，相同工具鏈與原始碼可比較 application hash。研究入口不輸出可安裝的檔案。

## 檢查擁有的 ZIP

```sh
python3 -B firmware/ota/release.py inspect seller-application.zip
python3 -B firmware/ota/release.py inspect seller-application.zip --public-key device-trust.pem
```

工具對 application-only ZIP 在記憶體內查核 manifest、`.dat` init packet、大小、SoftDevice 需求、應用版本及內容 SHA-256。用第二個命令查核 P-256 需要 Python `cryptography` 和 SPKI PEM 公鑰。報告只證明該 ZIP 的內容和所提供公鑰一致。該公鑰是否已由實機信任仍取決於設備證據。

## 建立發布證據

複製空的 `firmware/ota/evidence.json` 為本機審查記錄，使用十進制 JSON 數字。把讀回及廠商證明留在本機。下列 `reference` 用於追溯文件或樣機記錄，內容需由維護者核實。

|欄位組|所需證據|
|---|---|
|`board`| `reference`、`profile`、`part`（FICR 的字串 `52811`）、`revision`、`panel`、13-byte `configuration`、`flash_bytes`、`ram_bytes`。|
|`bootloader`| `reference`、實機 Bootloader `sha256`、`public_key_sha256`（SPKI DER SHA-256）、`softdevice`、`sd_fwid`、`hardware_version`、`installed_dfu_version`、`installed_app_bytes`。另記錄 `address`、`app_start`、`ram_start`、`fds_start`、`preserved_bytes`、`mbr_params`、`settings_address`、`settings_version`。|
|`bootloader` 的規則| `signed_updates`、`signed_boot`、`prevent_downgrade`、`accept_same_version` 都用布林值，`bank_policy` 為 `dual-only`、`single-fallback` 或 `single-only`。|
|`recovery`| `reference`、原廠恢復 ZIP `archive_sha256`、恢復後的 `gatt_version`、`bootloader_sha256`、`preserved_fds_verified`，需要單銀行時也包含 `interrupted_single_bank_verified`。|
|`qualification`| `reference`、已在相同實機板版測試的 `bootloader_sha256`、`candidate_archive_sha256`、`recovery_archive_sha256` 及 `upgrade_recovery_and_afe_regression_passed`。此項供正式發布時填寫。|

|步驟|輸出與條件|
|---|---|
|`check --evidence … --public-key … --recovery … --app-version …`|檢查實機分區、Bootloader 信任及版本規則、恢復簽章、更新與還原方向的銀行容量。預設證據未齊，回傳非零退出碼。|
|`stage` 加上上述參數、`--signing-key … --nrfutil … --output …`|實機相容與恢復關卡通過後，才在暫存區由 GNU objcopy 轉換 HEX/BIN，對照 Flash 載入區，交給 Nordic pc-nrfutil 6.1.7 簽署 app-only ZIP。重新核對簽章、應用資料、版本、FWID 及啟動驗證後，輸出私用 `candidate-application.zip` 供已授權樣機驗證。|
|`promote` 加上上述查核參數、`--candidate … --output …`|核對已通過樣機驗收的原 ZIP hash 及相同 ELF。複製原候選與恢復的 ZIP 位元組，不重新簽名。輸出 `AFE_nRF52811_SSD1619_OTA.zip`、`Stock_nRF52811_SSD1619_Recovery.zip`、`SHA256SUMS`、`manifest.json` 及 `COMPATIBILITY.md`。|

簽署金鑰由獲授權者在本機持有，放在 repository 外。工具先比對其公開金鑰指紋。可由賣家簽署相同映像，再把樣機實測通過的 ZIP 交由 `promote` 驗證。使用 [Nordic pc-nrfutil 6.1.7](https://github.com/NordicSemiconductor/pc-nrfutil/releases/tag/v6.1.7) 的傳統 nRF5 SDK 工具。

正式發布成功後，維護者可把核准的 `manifest.json` 加入 `firmware/ota/catalog.json` 的 `releases`。Studio 檢查本機 ZIP 的 SHA-256，再比對連線取得的 GATT 資料。實機板版及 Bootloader 比對仍依該次的相容性報告。

[相容性報告](FIRMWARE_COMPATIBILITY.md) · [iPhone 查核和恢復](IOS_DFU_GUIDE.md)
