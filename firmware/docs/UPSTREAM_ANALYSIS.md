# 上游研究

基線 [tsl0922/EPD-nRF5 7e319619](https://github.com/tsl0922/EPD-nRF5/tree/7e3196193997bd6a4644610c41d54a76eff88760)。Studio 基線 [9d08521f](https://github.com/HFSa924/e-paper-studio/tree/9d08521f0eaa57335069098df654e75655a4ef25)。下列路徑均相對上游根目錄。

|路徑 / 符號|基線行為|
|---|---|
|main.c timers_init、clock_timer_timeout_handler、set_timestamp|重複 app_timer 每 1000 ms 遞增 RAM timestamp。52811 專案 APP_TIMER_V2_RTC1_ENABLED，LFCLK RC。每秒回調與 BLE 連線分開。EPD_CMD_SET_TIME 在基線把整數小時時差加進 epoch。|
|EPD/EPD_service.c ble_epd_on_timer、epd_gui_update|clock 時 timestamp % 60 == 0，calendar 時 % 86400 == 0，或強制更新才入 app_scheduler。主循環 app_sched_execute 消費工作。picture 停止排程重繪，timer 仍可計時；有 wake pin 的 picture 模式在廣播到期可能進 System OFF。|
|EPD/EPD_service.c on_disconnect；main.c idle_state_handle|斷線清 handle，處理 sleep 和 GPIO 引用。System ON idle 可由 timer 喚醒。|
|GUI/GUI.c DrawGUI、DrawTime、Draw7Number；GUI/Adafruit_GFX.c GFX_nextPage|位元遮罩選七段，水平 / 垂直整數掃線逐行增減寬度形成斜角。每個 strip 重畫場景；三色分帶含黑紅兩個位面。GUI/Lunar.c 有農曆查表，GetJieQi 的年範圍限 2000–2050。|
|EPD/SSD16xx.c SSD16xx_WriteImage、SSD16xx_Refresh、SSD16xx_Sleep|分帶設定 RAM window 和 X/Y counter，逐帶送 RAM1/RAM2，合計每面 15000 bytes。一次完整 0xF7 update activation，BUSY 高有效。init 前序含 reset，刷新後還原 window、sleep、200 ms、GPIO uninit。原生時鐘沒有只更新數字區域的波形路徑。|
|EPD/EPD_driver.c EPD_GPIO_Init、EPD_SPI_Write、EPD_SPI_Read、EPD_WaitBusy|nrf_drv_spi 在共用 MOSI 資料腳切換方向，BUSY timeout 迴圈延遲、餵 watchdog。上游 timeout 只跳出，呼叫方沒有獨立成功結果。|
|main.c main；GUI/GUI.c DrawTimeSyncTip|RAM 初值 1735689600 為 2025-01-01。開機強制入隊；DOG reset 特別在 RAM 換成 calendar、傳 0。一般開機沿用已保存 display_mode，空白配置初始化為日曆；2025 年 1 月的時鐘或日曆會畫 SYNC TIME。提示依年月，並非 RTC 有效位。|
|EPD/EPD_config.c epd_config_read/write；EPD_service.c epd_update_display_mode|Nordic FDS file 0 / key 1 保存 GPIO、mode、week_start，沒有時間來源。|
|Makefile、emulator.c DrawBitmap、.github/workflows/build.yml|Windows GDI 把同一 DrawGUI 的分帶轉色預覽。CI 編的是 emulator.exe。本研究在 Linux 逐帶輸出 palette index 並用 Pillow 封裝 PNG。|
|EPD/EPD_service.h、html/、main.c gatt_evt_handler|vendor 0001 service、0002 write/write-without-response/notify、0003 read version。SET_TIME 0x20、WRITE_IMAGE 0x30、設定與 reset 0x90 系列。實際傳輸長度按 ATT MTU 減 3。|
|docs/datasheets/SSD1619A.pdf §6.8、EPD/SSD16xx.c|控制器文件列出 partial update、OTP 溫度區間和 LUT。RAM window 只限制資料寫入；面板波形與驅動電壓須另有相符規格。沒有採用其他面板 LUT。|

## 商業版本研究

查核上游公開 refs 得到 main 及 sdk10；後者為舊 nRF51 小容量工程。另從 GitHub forks API 查閱首 100 個 forks，抽查以下三個有差異的來源。樣本不足以證明其他 repo 沒有賣家功能。

- Hema 2.13 吋衍生工程可供比較板型，尺寸與本機不同。[jam422470459/EPD-nRF52-hema213](https://github.com/jam422470459/EPD-nRF52-hema213/tree/52698b79e08e8defcfd5f51737b58ff734746a61)
- 自用衍生版本的文件亦將局刷 LUT 列作研究方向。[YCD12/EPD-nRF5_DYC](https://github.com/YCD12/EPD-nRF5_DYC/tree/f2889f4a6d14beb877cd8fac9b43814aea69b673)
- 日本曆版本新增 GUI/JapaneseCalendar.c、JapaneseRokuyo.c，是本地資料和模板擴展的實例。[jyh9521/EPD-nRF5-JP](https://github.com/jyh9521/EPD-nRF5-JP/tree/407489ecd57e8ab2aa21dd62b6a7d2f5b883cf72)

賣家聲稱升級版具備時鐘局刷、倒數、六圖輪播、TODO、課表、名片及 QR。標準版只支援單圖。此次查核未建立任何一個 fork 與該賣家韌體的對應關係。

倒數只需有效本地日期與目標日，TODO / 課表可用有界記錄配現有字型或同步文字點陣。名片 / QR 可由 Studio 產生小單色資產；私人資料須先處理配對及存取權限。排程與圖像儲存可獨立，六頁原生模板、稀疏壓縮圖及外置 Flash 六圖是不同容量模型。商品文案不足以判別所用方法。標準版硬件應先確認外置儲存、面板標記和波形，再決定相容性。
