# 資料來源與 Gateway

資料來源按產品與位置保存獨立狀態。`Retry-After` 可用時採其指示。HTTP 403 及 429 進入各自的冷卻。CORS 或傳輸失敗時可使用配置的 Gateway，明確收到的存取拒絕會保留。網絡中斷時，可用快取會保留擷取時間，超出有效期的資料會標示或跳過。網頁、API 及設備時間各自記錄。

## 公開端點檢查

2026-11-29 使用澳門附近固定公開測點、以 Pages Origin 查詢。HTTP 狀態屬該次觀察。Chromium 自動化另用模擬資料核對顯示與錯誤流程。可用 `python3 tests/live_providers.py` 重測。

|來源|實際結果與呈現|
|---|---|
|Open-Meteo Forecast|200 JSON 且 CORS 可用。以模型時間和 UTC 偏移解碼，標示模型及預報。|
|BigDataCloud Reverse Geocode|200 JSON 且 CORS 可用。定位授權後依城市、地區與鄉鎮名稱顯示。|
|ADSB.lol|直接請求曾回傳 200 但沒有相應 CORS，重測為 503，現有 Worker 路由回傳 429 及 120 秒 Retry-After。保留限流與網路故障結果。|
|Airplanes.live|403。瀏覽器收到 403 時顯示拒絕及冷卻。|
|OpenSky public|200 JSON，當次 CORS 限於 OpenSky 網站。合法認證的 Gateway 流程有程式及單元測試基礎，待實際 Secrets 配置與 API 驗證。|
|ADSBDB|200 JSON，公共航線查詢可用。無已知起訖或機型時顯示空值。|
|RainViewer|200 公共影格資料及 200 PNG。採視覺相對色階和資料範圍。中心覆蓋未知時，無回波條件不成立。|
|香港天文台|實測 256 km KML 與時序 PNG 都為 200，直接未提供 CORS。現有 Gateway 的 KML 路徑回傳 200。以 KML 影格之邊界重投影，標示原圖相對回波。|
|NASA GIBS / Himawari IR|200 PNG 且 CORS 可用。以 WMS 請求時間呈現，色階表達影像強度。|
|OpenStreetMap|200 PNG 且 CORS 可用。底圖有 OSM attribution，失敗時採 Natural Earth 概略海岸線。|
|澳門 SMG|公開網站 HTML 為 200。雷達產品路由、色標與範圍尚缺可驗證規格，Studio 尚未開啟該供應商。|
|Studio 自訂 JSON、RSS、ADS-B 及衛星影像|設定由使用者提供。自訂 HTTPS 資料依各來源 CORS、授權及回應格式。JSON 欄位綁定與模擬擷取通過。|
|Cloudflare 公開 Gateway|正式 `/health` 為 200、版本 0.2.1。新 Worker 在本機單元與 Wrangler dry run 通過，正式部署需帳戶權限。|

空的 ADS-B 回應會顯示可見數量及覆蓋未知。API 限流、拒絕、無覆蓋、讀取中及過期快取各有狀態。雷達影像先按原始像素分類，使用最近分類的地理取樣及紅灰網點，色階為視覺強度。當前沒有得到可逐像素定量的 dBZ 或 mm/h 對照。衛星實際觀測時間依來源中繼資料，目前 GIBS 模式只標註請求影格時間。

產品文件與授權請查閱各服務。 [Open-Meteo](https://open-meteo.com/en/docs) · [OpenSky](https://openskynetwork.github.io/opensky-api/rest.html) · [RainViewer](https://www.rainviewer.com/api.html) · [香港天文台](https://www.hko.gov.hk/tc/wxinfo/radars/radar.htm) · [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/) · [OpenStreetMap attribution](https://www.openstreetmap.org/copyright) · [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/)

## Worker 路由

- `/health` 與 `/v1/health` 回報版本與已配置路由。
- `/v1/adsblol/LAT/LON/NM`、`/v1/airplanes/LAT/LON/NM`、`/v1/opensky?lamin=...&lomin=...&lamax=...&lomax=...` 以有效座標限制範圍。
- `/v1/route/CALLSIGN`、`/v1/rainviewer`、`/v1/rain_tile/v2/...`、`/v1/hko/wxinfo/radars/...`、`/v1/gibs?...` 對應單一產品。
- `/?url=...` 保留上一版客戶端。Worker 只允許經 host／path／query 檢查的公共來源，重新導向同樣檢查。回應需符合格式和限額。快取及上游耗時以 headers 回報。

Origin 只限制瀏覽器跨站存取，部署者可另使用 Cloudflare rate limiting。記錄不應附帶精確位置或憑證。 [部署及 Secrets](DEPLOYMENT.md)
