# iPhone 查核與恢復

**目前實機升級暫停。請勿將 Experimental ZIP 傳給裝置。** 這一批 ZIP 的用途是離線核對 App 內容、簽章和 Flash 容量。

## 目前可以完成的查核

1. 在 Studio 的「設備與維護 → 韌體管理 → 查核 OTA ZIP」選擇本機 ZIP，核對 SHA-256 與構建的 `SHA256SUMS`。完整 ZIP、BIN、DAT 與測試公鑰可用離線 CLI 驗證。
2. 用 iPhone 開啟 **nRF Connect for Mobile**。先讓 Studio 斷線，再在 **Scanner** 選擇 `NRF_EPD_A2BB` 並連線。
3. 展開 EPD Service `62750001-D828-918D-FB46-B6C11C675AEC`。在可讀的版本 characteristic `62750003-D828-918D-FB46-B6C11C675AEC` 保存原始 byte。記錄命令 characteristic 的屬性。
4. 展開 `FE59` 並保存 `8EC90003-F315-4F60-9FB8-838830DAEA50` 的 Write／Indicate 資料。停留在目前的正常應用模式，完成後斷線。FE59 和版本記錄可供比對，Bootloader 版本及分區仍需獨立證據。

[nRF Connect for Mobile](https://apps.apple.com/app/id1054362403) · [相容性與 Init 風險](UPSTREAM_OTA_COMPATIBILITY.md)

## 恢復能力如何核實

|缺少的證據|取得方法|
|---|---|
|實機本體|比對同版設備的 PCB、面板標示、FICR PART／VARIANT／FLASH／RAM。先採賣家公開文件、同版板照片或由有權限的維修者唯讀識別。|
|實機 Bootloader、S112 及分區|由授權維修者唯讀核對 Flash 分區、UICR 指標、settings 的 DFU application version、App 大小和 Bootloader 指紋。現有 iOS GATT 無法提供這些資料。|
|可信簽章及恢復|需要該 Bootloader 實際信任的公開金鑰證據、具來源的可驗證應用映像、可進入 Bootloader 的恢復方式，並在同版可恢復樣機驗收。賣家已拒絕提供原廠恢復套件，這一項目前 Blocked。|
|SWD 讀取受阻|保存保護狀態和板版證據後停止。禁止 Mass Erase、Recover、解鎖或改寫 UICR 來取得備份。|

[唯讀硬件識別](HARDWARE_DISCOVERY.md) · [發布證據](OTA_BUILD.md)

## 待樣機通過發布關卡後

1. 以驗收報告核對同版設備、已驗證的 app-only ZIP、SHA-256 及相符恢復 ZIP。先備份 Studio 設定，記錄原有 GATT、設備模式與供電狀態。
2. 把通過驗收的 ZIP 放到 iPhone「檔案」。在 Nordic **nRF Connect** 的 Firmware Update 或 **nRF Device Firmware Update** 選擇該套件及已核對的設備。依該板驗收紀錄保持穩定供電，完成後保存日誌。
3. 用 nRF Connect 重新讀取版本及 GATT，回到 Studio 核對 AFE 協議、前 11 bytes 配置及 BWR 傳圖，再驗收斷線時鐘、天氣快取和輪播。重啟後核對設定，斷電後核對時間待同步狀態。
4. 若中斷，只遵循該板已驗證的恢復手冊。仍可連到原應用時先保存版本和設備狀態。若只見 DFU，先依樣機紀錄確定是同一塊設備，並以獲信任且版本相容的恢復套件處理。舊 App 可能已失效。若恢復來源未驗證或簽章、FWID、版本被拒絕，保存 Nordic 日誌和 ZIP 雜湊後停止。

[Nordic iOS 使用手冊](https://nordicsemiconductor.github.io/IOS-nRF-Connect/assets/files/UserManual.pdf) · [實機驗收清單](HARDWARE_ACCEPTANCE.md)
