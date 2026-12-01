# 已知限制與待完成

|項目|狀態與影響|
|---|---|
|Bluefy、Chrome、Edge 與屏幕|Chromium 前景 UI、各視窗及模擬 GATT 已測。iPhone 真機 Bluefy、Windows／macOS 瀏覽器的 BLE、刷新耗時與長期輪播需驗收。Web 背景保活受平台限制。|
|Legacy 刷新|0x19 只提供 GATT 結果。1 分鐘或 45 秒保護設定屬實驗，面板壽命與長期每分鐘刷新仍待驗。|
|AFE|nRF52811 研究構建已連結。真實 FDS 分區、SoftDevice、Bootloader 與恢復路徑尚未核實。持久多張圖片及真正局刷待確認。|
|可編排內容|已支援版面拖曳／尺寸、綁定、數值／進度／趨勢及本地日曆類模板。部分內建頁保留固定 Canvas 版面。地理 Widget、圖元旋轉、各圖元獨立排程、每頁具名的全部模板配置及全部提案模板尚未完成。|
|個人同步|ICS、CSV、RSS 及自訂 HTTPS JSON 已實作。ICS 讀取起始事件，RRULE 展開仍待實作。CalDAV、Google OAuth、iOS 原生資料、Webhook 與常駐 BLE 網關需後續整合或配置。|
|地理產品|已有向量海岸線、重點城市及珠三角四個主要機場，完整離線道路圖層待補充、風暴路徑、數值 dBZ／mm/h、逐像素雨區覆蓋與可信回波移向。SMG、可見光、水汽及其他 IR 產品需要公開規格與授權。已支援航空高度、方向及手動指定航班；機場篩選仍待實作。|
|圖像及字型|八種可比較算法。Blue-noise 待驗證。常用繁體文字使用隨附宋體子集，其他字符依系統字型。照片裁剪以 Fit／Fill、旋轉、縮放和平移實現。|
|本機資料|IndexedDB／localStorage 受 OS 清理、私人瀏覽及各平台影響。可下載設定備份。|
|外部能見度|供應商授權、覆蓋、配額及 CORS 各有差異。Worker 與 Pages 各自部署。|

[測試及驗收](TEST_REPORT.md) · [供應商證據](DATA_SOURCES.md) · [AFE 詳細限制](../firmware/KNOWN_LIMITATIONS.md)
