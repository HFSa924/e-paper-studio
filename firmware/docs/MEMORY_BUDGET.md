# nRF52811 研究編譯預算

GNU Arm Embedded GCC 12.2，Cortex-M4 soft float，-Oz、LTO、newlib-nano。以下均為候選工程或上游檔案數值。實機分區及 stack 高水位仍待量測。

|區段|位址或依據|Bytes|
|---|---|---:|
|S112 7.3.0 + MBR 預留|0x00000 至 0x18fff|102400|
|上游 SoftDevice HEX 的 Flash 資料位元組|0x00000 至 0x18f13，跳過空洞|100884|
|Application 可用|0x19000 至 0x26fff|57344|
|Application 已用，含 data 載入映像|0x19000 至 0x26f7b|57212|
|Application 餘量|至 FDS 起點|132|
|FDS 含 GC 空間|0x27000 至 0x28fff|8192|
|Bootloader 工程區段|0x29000 至 0x2dfff|20480|
|上游 bootloader HEX 的 Flash 資料位元組|另有 8 bytes 高位址設定|18588|
|MBR 參數及 bootloader settings 候選區|最後兩個 4 KiB 頁|8192|
|SoftDevice / 系統 RAM 預留|0x20000000 至 0x200022d7|8920|
|Application RAM|0x200022d8 至 0x20005fff|15656|
|靜態 RAM 含對齊|RAM 起點至 heap 起點|3776|
|靜態雙色分帶，共 16 行|已計入靜態 RAM|1600|
|Heap 預留|__HeapBase 至 __HeapLimit|8192|
|Stack 預留|__StackLimit 至 __StackTop|2048|
|Heap 與 stack 預留之間的空間|連結結果|1640|
|點陣字型合計|已計入 Application|10571|

字型符號大小：{'info_ascii': 688, 'info_chars': 44, 'info_descenders': 18, 'u8g2_font_helvB14_tn': 287, 'u8g2_font_helvB18_tn': 389, 'u8g2_font_wqy12_t_lunar': 4830, 'u8g2_font_wqy9_t_lunar': 4315}。

一幅 400 × 300 BWR 原圖佔 30,000 bytes，六幅共 180,000 bytes。FDS 兩頁之一供 GC，另須扣除記錄標頭、硬件設定及兩代 AFE 記錄。此配置給持久圖像的 quota 為 0 bytes / 0 張。模擬雷達 fixture 壓至 5706 bytes，甚至超過一個 FDS 資料頁。每行解壓需 100 bytes。壓縮率依內容而變。

GUI 上游 linker 給整個晶片末端作 application 上限。研究 linker 在 0x27000 截斷，並檢查每一個 LOAD section。真實 SoftDevice 要求的 RAM 起點、BLE attribute table、FDS/DFU reserve、IRQ 間 stack 峰值都需在相符的板上驗證。
