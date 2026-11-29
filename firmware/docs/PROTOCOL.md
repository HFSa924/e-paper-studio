# AFE V0.1.0 能力及同步協議

同一 vendor base 62750000-d828-918d-fb46-b6c11c675aec。服務 0001、原 write/notify 0002、原版本 0003。新的唯讀 0004 是 GET_CAPABILITIES，五 bytes 為 ASCII AFE、schema=1、flags。bit0 INFO_CLOCK、bit1 原子設定、bit2 診斷、bit3 分鐘時差校時。Studio 先探索再讀。缺少或不識別時繼續使用 0x19 路徑。

|0002 指令|資料及確認|
|---|---|
|0x20 legacy|原 epoch BE32、可選整數小時時差及 mode。picture/calendar/clock 原值 0/1/2。能力確認後才可用 3。|
|0x43 AFE 時鐘|恰好 7 bytes，opcode + UTC LE32 + 有號分鐘時差 LE16，時差限 ±840，2000–2099 年。啟動 INFO_CLOCK、沿用 FDS mode 保存。GATT write response 只表示傳輸。|
|0x41 原子快照|20 bytes，適用 ATT MTU 23，使用有回應的 write。傳前檢查能力。無需組裝跨封包的 staging buffer。|
|0x42 讀統計|回傳 16 bytes，42、版本 1、最後 AFE page、flags (bit0 低電壓、bit1 BUSY fault)，接續三個 LE32：自開機自主 full 嘗試次數、當日嘗試次數、最後一次服務處理 ticks。52811 研究 profile 為 16384 ticks/s。裝置不支援 partial，partial 次數為零。|

0x41 固定長度資料皆為 little-endian。0 opcode、1 schema、2 transaction ID、3 theme（0/1/2）、4 排程（bit0 輪播、bits1–3 最短間隔 profile、bit4 夜間固定時鐘、bit6 十二小時）、5 model weather present、6 signed °C、7 RH%、8 每日最大降雨機率%、9 WMO code、10–13 model UTC、14–15 TTL 分鐘、16–19 IEEE CRC32（覆蓋前 16 bytes）。目前只存 Open-Meteo 模型；缺值時 Studio 保留上一筆提交。關閉 weather 並保存會明確清除。資料新鮮度由 UTC 與 TTL 判定；開機未校時的快取顯示 stale。

一次成功的持久化回覆為 41 01 ID 01；錯誤狀態以 signed int8 表示，-1 為長度、schema、欄位或 CRC 錯誤，-2 前一筆交易尚未結束，-3 儲存失敗。相同設定重送回覆成功，不額外寫 Flash。FDS callback 成功後才更新 RAM 並回覆；中途斷線可能已成功寫入，前端顯示未知並允許重送。SDK 固定 FDS record 32 bytes，包含 AFE1、generation、20 bytes 快照及記錄 CRC32，使用兩個 key 留存前一代。

模式 0/1/2/3/4/5 的區別依使用處境：持久化 legacy mode 0–3；本地頁面 ID 4 是天氣、5 是模擬狀態頁。間隔 profile 0–5 分別代表 5、1、15、30、60、1440 分鐘。每日 profile 在有有效時間時選原生日曆。模式切換與持久快照不是同一交易。

0x30 legacy 仍接受上游 plane/chunk/RLE 表示。AFE 0x41 的格式與 legacy 0x30 無關。目前不宣告資產上傳或任意大小分片能力，不開放日程等私人資料。原 GATT SEC_OPEN，main.c 回覆 pairing not supported；需另做授權、bonding、重放防護及安全遷移後才擴展私人資料同步。
