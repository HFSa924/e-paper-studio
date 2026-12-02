# iPhone 的 Secure DFU 查核、升級與恢復

## 目前可做的唯讀查核

1. 在 Studio 斷開設備，讓 iPhone 的 **nRF Connect for Mobile** 單獨連線。於 **Scanner** 選擇 `NRF_EPD_A2BB`，按 **Connect**。
2. 展開 `62750001-D828-918D-FB46-B6C11C675AEC`。對可讀的版本 characteristic `62750003-D828-918D-FB46-B6C11C675AEC` 按讀取，記錄原始 byte `19`。記下命令 characteristic `62750002-D828-918D-FB46-B6C11C675AEC` 和它顯示的屬性。
3. 展開 **Secure DFU / FE59**，保存 `8EC90003-F315-4F60-9FB8-838830DAEA50` 及其 **Write、Indicate** 的畫面。此階段在服務列表查看即可，保持設備在原應用程式模式。
4. 匯出 nRF Connect 連線日誌或留存截圖，記錄商品版、型號、目前顯示模式及 13-byte 配置。斷開 nRF Connect 後，也可於 Studio「設備與維護 → 韌體管理」執行唯讀服務探索和本機紀錄下載。若 Bluefy 沒有收到 FE59 權限，以 nRF Connect 紀錄為實機依據。
5. 向賣家索取可涵蓋同一 PCB revision 的 SoftDevice、Bootloader、簽署公鑰指紋、已簽署的原廠 app-only 恢復 ZIP、SHA-256 及中斷恢復方法。實機驗證狀態見相容性報告。

[nRF Connect for Mobile](https://apps.apple.com/app/id1054362403) · [Nordic iOS 手冊](https://nordicsemiconductor.github.io/IOS-nRF-Connect/assets/files/UserManual.pdf) · [相容性報告](FIRMWARE_COMPATIBILITY.md)

## 發布與恢復均獲驗證後

1. 先在同一 PCB revision 的已確認可恢復樣機驗收。把通過驗收的應用 ZIP、相容恢復 ZIP、校驗碼及相容性報告存到 iPhone 的「檔案」。用 Studio「查核 OTA ZIP」比對指紋及設備 GATT，再核對報告內的 Bootloader、板版及版本條件。
2. 先記錄目前版本、配置、剩餘電量及顯示設定。停止 Studio 自動發送並斷開裝置。保持穩定供電。把手機放近該設備，在 nRF Connect 連回目標並進入 **DFU / Firmware Update**，選擇已查核的 application distribution ZIP。由 Nordic 工具引導進入 Bootloader，留在前景等待結果，保存更新日誌。
3. 設備重新廣播原名稱後，重新掃描及連線。讀取版本，AFE V0.1.1 對應 `0x1B` 及 AFE 協議 1。檢查面板配置的前 11 bytes、三色傳圖、BUSY 及 5 分鐘刷新保護。同步時間與天氣後斷開 BLE，確認時鐘、自主輪播、開機配置及時間有效性。使用「記錄現在版本與能力」保存這次 GATT 結果。
4. 需要回退時，若 AFE 可運作，先切換到原生日曆或時鐘，避免保存 mode 3。檢查專為目前 DFU 版本驗證過的恢復 ZIP，按相同的 Nordic 程序恢復。讀回 `0x19`、EPD 服務、GPIO、日曆／時鐘與傳圖，並和升級前的 FDS 記錄比對。

## 若傳輸中斷

仍能連回原應用程式時，先核對已安裝版本與目前狀態。若樣機文件記載設備停留在 Secure DFU Bootloader，按該組板子的已驗證重入步驟，確認廣播來自原設備，再用配對的相容 ZIP 重新傳輸。單銀行失敗時可能只保留 Bootloader。遇到簽章、FWID 或版本拒絕，保留完整 Nordic 日誌與套件 SHA-256，交由賣家核對簽署或恢復來源。若沒有可信的 Bootloader 重入或恢復途徑，維持 Blocked。

驗收及恢復授權以個別樣機為準。SWD 的用途先限於讀取識別及布局證據，詳見硬件識別文件。

[唯讀硬件識別](HARDWARE_DISCOVERY.md) · [原生功能驗收](HARDWARE_ACCEPTANCE.md)
