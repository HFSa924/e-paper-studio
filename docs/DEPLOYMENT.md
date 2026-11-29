# 部署與回退

## GitHub Pages

現有專案使用 GitHub Pages 的 `main` 分支與根目錄。靜態發佈需要根目錄 HTML、`.nojekyll`、`afe.js`、`sw.js`、`version.json`、`studio/` 和 `firmware/hardware_profiles/`。資源相對於專案根目錄，正常路徑為 `/e-paper-studio/`。版本發佈時把 `version.json`、`sw.js` 的 build ID 同步變更。Manifest commit 指向已驗證的程式提交。

在新瀏覽器驗證首頁及預覽、`version.json` 與 `studio/bootstrap.mjs` 的 MIME，以及 Service Worker build。已開啟頁面可於「設備 → 網頁更新」檢查及套用更新，忙碌時會等待。 `?v=0.3.0` 標識要求的版本，此靜態網址服務目前版。 `?nocache=1` 嘗試向網絡讀取。 `?clearcache=1` 清理本程式 Shell 後移除旗標。 `?safe=1` 暫停自動傳送與輪播。 `?debug=1` 開啟診斷。 `?reset=1` 要求確認本機設定重置及備份。

回退基準為 `stable/v0.2.1`（`bc71bc5`）。保留 `main` 歷史時，以新提交還原上一版的靜態檔案，並替換為新的應用 scope 專用 service worker build。原 V0.2.1 worker 的快取前綴較寬，部署回退時先保持 0.3.0 的 scope 限制。切換時在瀏覽器更新區套用 Shell，或在設備空閒時以 `?clearcache=1&safe=1` 清理。 [穩定基準](https://github.com/HFSa924/e-paper-studio/tree/bc71bc510eab9b1b81ccf5c2c9fa9d13a4ca600c)

## Cloudflare Gateway

`wrangler.toml` 對應 `epaper-gateway`。以具部署權限的 Cloudflare 帳戶，在專案根目錄預建及部署。 `STUDIO_ORIGIN` 設精確 Origin。可選 rate-limit binding 為 `RATE_LIMITER`。如有授權，以 Workers Secrets 登錄 `OPENSKY_CLIENT_ID` 與 `OPENSKY_CLIENT_SECRET`。OAuth bearer 由 Worker 短期保存，帶憑證的回應無公共快取。部署的日志及分析須避免收集完整查詢位置。

```sh
npx wrangler@4 deploy --dry-run
npx wrangler@4 deploy
curl -fsS -H 'Origin: https://hfsa924.github.io' https://epaper-gateway.sithoufai.workers.dev/health
```

新 Worker 同時接受現有 `/?url=` 與 `/v1/` 供應商路由。部署後確認 health 版本、允許公共端點、JSON／KML 及 image 格式、快取與 429 行為。回退可從 Cloudflare 部署紀錄選上一版。Pages 和 Worker 可各自回退。 [資料來源與 Gateway](DATA_SOURCES.md)

## 本次部署查核

2026-11-29 核對 GitHub Pages 仍提供 V0.2.1，遠端 `main` 為 `bc71bc5`。Git HTTPS 拒絕目前憑證，GitHub Connector 建立備份 ref 回傳 403 `Resource not accessible by integration`。開發分支與穩定基準已保存在工作區及完整 Git bundle。原始碼 ZIP 可作靜態部署。

Wrangler 4 預檢可組裝 V0.3.0 Worker。執行環境尚未登入 Cloudflare，正式 `/health` 回報 V0.2.1。Worker 版本切換以配置完成後的公開 health 回報為準。
