# 裝置配置

|項目|證據|
|---|---|
|NRF_EPD_A2BB、0x19、Driver ID 0x02、4.2 吋 400 × 300 黑白紅|使用者的 Studio／微信小程序 GATT 與實機顯示結果。0x02 對應上游 SSD1619 三色型號。實體面板料號待核實。|
|nRF52811 Cortex-M4 64 MHz、192 KiB Flash、24 KiB RAM|賣家標示，配置與上游 EPD_CFG_52811 的固定引腳吻合。晶片仍待 FICR／封裝核實。|
|1100 mAh、USB Type-C|賣家標示容量及充電用途。實測電流、耗時、容量與 USB 資料能力待確認。|
|244 bytes、ACK 10|使用者記錄的可用資料長度及小程序設定。Studio 讀取韌體回報；找不到長度時採 20 bytes。預設每包有回應。|
|FE59、Buttonless DFU Without Bonds|使用者以 iPhone nRF Connect 實機觀察。Characteristic 8EC90003-F315-4F60-9FB8-838830DAEA50 為 Write／Indicate。更新信任及分區仍待核對。|
|邊緣與視讀|先前觀察 1 px 可見但邊緣較淡，2 px 較穩定。用安全區、像素對齊及筆畫補償調節。紅與灰網點、宋體大小及 SSAA 應在面板上逐項確認。|

`1413060504030202FF12070000` 的前 11 bytes 為 MOSI 20、SCLK 19、CS 6、DC 5、RST 4、BUSY 3、BS 2、型號 2、Wakeup FF、LED 18、EN 7。此次後兩個 bytes 為圖片模式 00 及週起始 00。早前實機紀錄以 01 表示日曆模式。小程序 `141306050403020712` 的順序是 MOSI、SCLK、CS、DC、RST、BUSY、BS、EN、LED。 [上游完整分析](../firmware/docs/UPSTREAM_ANALYSIS.md) · [配置 JSON](../firmware/hardware_profiles/nrf52811-ssd1619-bwr.json)

實機發布前核實晶片、硬件及面板料號、SoftDevice、Bootloader、Flash／FDS 分區、簽署和回退。刷新設定的 45–180 秒是本機最低保護值，不能據此推算面板壽命。 [唯讀辨識及回復](../firmware/docs/HARDWARE_DISCOVERY.md) · [功耗及壽命研究](../firmware/docs/POWER_AND_LIFETIME.md)
