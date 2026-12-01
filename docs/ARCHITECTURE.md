# 系統架構

## 入口與狀態

`index.html` 提供靜態外殼。`studio/bootstrap.mjs` 載入可獨立測試的 ES modules，再掛上原有相容性與 Canvas 圖元。瀏覽器直接載入檔案，GitHub Pages 沿用原來的專案 base path。

`AppStore` 保存工作台狀態。編輯、預覽、輪播、設備連線、刷新佇列、最後 GATT 傳送及設備完成回報有個別欄位。舊設定由 `loadSettings()` 遷移至含 schema 的自動化設定；校準及模板沿用既有儲存鍵。Canvas 仍讀取既有設定格式。`frame-renderer.js` 為每次生成建立設定快照，並在結束時還原編輯區。

|責任|執行位置|
|---|---|
|設備狀態及能力探索|`studio/core/device.mjs`、`afe.js`、`studio/runtime.js`|
|單一前景排程、播放清單與預先擷取|`studio/core/automation.mjs`、`studio/runtime.js`|
|最新待送畫面、刷新鎖與傳送檢查|`studio/core/refresh.mjs`、`studio/frame-renderer.js`、`studio/app.js`|
|來源擷取、快取及過期|`studio/core/providers.mjs`、`studio/source-products.js`、IndexedDB|
|地理投影、分類及原生 BWR|`studio/core/geography.mjs`、`studio/geo-views.js`、`studio/rendering.js`|
|版面、資料綁定及圖層|`studio/templates.js`、`studio/layout-editor.js`、`studio/image-editor.js`|
|同頁工作台、時間軸操作與版本／快取|`studio/interface.js`、`studio/timeline.js`、`studio/updates.js`、`sw.js`|
|澳門公眾假期|`studio/core/macao-holidays.mjs`、`studio/presentation.js`|

```mermaid
flowchart LR
    A[資料來源及 Gateway] --> B[Studio 資料管理及快取]
    B --> P[本機預覽]
    B --> Q[前景排程與傳輸佇列]
    Q --> R[當刻 Canvas 渲染]
    R --> L[Legacy 位圖與刷新命令]
    R --> E[AFE CRC 傳圖]
    B --> S[AFE 設定、天氣與校時]
    S --> M[MCU 計時、快取及自主渲染]
```

自動化以絕對分鐘邊界或本地時刻計算下一次工作。歷史渲染及寫入耗時用於預抓資料。畫面到期且裝置就緒後才生成。回到前景時計算目前工作，過期畫面直接失效。Legacy 裝置只提供寫入結果及本機保護倒數。AFE 圖片交易有完成回覆。

時間軸根據啟播時間與總週期定位段落。每段有獨立 ID，重用同一版面時保留順序與長度。新段落預設在進入時刷新一次，資料更新由各自來源處理。從舊版帶來的輪播保留既有設定；選定總週期或用新版按鈕開始後採用固定時間軸。手動暫停會保留位置，切回前景會捨棄已到期段落。

內建資訊頁沿用設備校準過的圖元。地圖、雷達與衛星先產生各自的原生點陣，再與文字及向量疊合。照片獨立量化，註記與 QR 保持硬邊像素。相同位面可送往預覽、編譯器或 BLE。 [像素與傳輸](BLE_PROTOCOL.md)
