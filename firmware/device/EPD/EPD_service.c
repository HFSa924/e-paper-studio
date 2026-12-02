/* Copyright (c) 2012 Nordic Semiconductor. All Rights Reserved.
 *
 * The information contained herein is property of Nordic Semiconductor ASA.
 * Terms and conditions of usage are described in detail in NORDIC
 * SEMICONDUCTOR STANDARD SOFTWARE LICENSE AGREEMENT.
 *
 * Licensees are granted free, non-transferable use of the information. NO
 * WARRANTY of ANY KIND is provided. This heading must NOT be removed from
 * the file.
 *
 */

#include "EPD_service.h"

#include <string.h>

#include "app_scheduler.h"
#include "ble_srv_common.h"
#include "main.h"
#include "profile.h"
#include "picture_upload.h"
#include "lifetime.h"
#include "app_timer.h"
#include "nrf_delay.h"
#include "nrf_gpio.h"
#include "nrf_log.h"
#include "nrf_pwr_mgmt.h"
#include "sdk_macros.h"

#if defined(S112)
#define EPD_CFG_52810 {0x14, 0x13, 0x12, 0x11, 0x10, 0x0F, 0x0E, 0x02, 0xFF, 0x0D, 0x02}
#else
#define EPD_CFG_DEFAULT {0x0A, 0x0B, 0x0C, 0x0D, 0x0E, 0x0F, 0x10, 0x03, 0x09, 0x03}
// #define EPD_CFG_DEFAULT {0x05, 0x08, 0x09, 0x0A, 0x0B, 0x0C, 0x0D, 0x01, 0x07}
#endif

static uint32_t rle_decompress_from(const uint8_t* src, uint32_t src_len, uint32_t* src_pos, uint8_t* dst,
                                    uint32_t dst_len) {
    uint32_t dst_pos = 0;
    while (*src_pos < src_len && dst_pos < dst_len) {
        uint8_t control = src[*src_pos];  // peek, don't consume yet
        if (control & 0x80) {             // repeat run
            uint32_t count = (control & 0x7F) + 3;
            if (*src_pos + 1 >= src_len) break;    // need value byte
            if (dst_pos + count > dst_len) break;  // won't fit — retry later
            (*src_pos)++;                          // consume control
            (*src_pos)++;                          // consume value
            uint8_t value = src[*src_pos - 1];
            for (uint32_t j = 0; j < count; j++) dst[dst_pos++] = value;
        } else {  // literal run
            uint32_t count = control + 1;
            if (*src_pos + 1 + count > src_len) break;  // need all literal bytes
            if (dst_pos + count > dst_len) break;       // won't fit — retry later
            (*src_pos)++;                               // consume control
            for (uint32_t j = 0; j < count; j++) dst[dst_pos++] = src[(*src_pos)++];
        }
    }
    return dst_pos;
}

static afe_lifetime_t lifetime;
static afe_picture_t picture;
static uint32_t last_duration_ticks,last_sync;
static uint8_t last_page;
static uint32_t last_day;
static bool force_frame;
static bool low_supply;
static uint16_t last_rail_mv;
#if defined(AFE_LITE)
static const uint8_t board_pins[] = EPD_CFG_52811;
static bool panel_enabled;
static bool legacy_upload;
static uint32_t legacy_touched;
static afe_picture_wire_t picture_wire;

static bool allow_manual_refresh(void) {
    uint32_t now = uptime_seconds();
    if (EPD_Faulted() || EPD_ReadBusy() || !afe_due(&lifetime, now, STANDARD_INFO)) return false;
    afe_started(&lifetime, now, timestamp() / 86400u);
    return true;
}
#endif
#ifndef AFE_MIN_RAIL_MV
#define AFE_MIN_RAIL_MV 0  /* Set only after measuring the board supply rail. */
#endif

static uint32_t page_since;
static uint32_t frame_hash;
static void write_strip(void *ctx,uint8_t *black,uint8_t *red,uint16_t x,uint16_t y,uint16_t w,uint16_t h) {
    epd_model_t *epd=ctx;
    unsigned n=((w+7u)/8u)*h;
    for(unsigned i=0;i<n;i++) {
        frame_hash=(frame_hash ^ black[i])*16777619u;
        if(red) frame_hash=(frame_hash ^ red[i])*16777619u;
    }
    epd->drv->write_image(epd,black,red,x,y,w,h);
}
static bool clock_synced;
static bool info_queued;
static bool profile_reply_pending;

static void epd_gui_update(void* p_event_data, uint16_t event_size) {
    epd_gui_update_event_t* event = (epd_gui_update_event_t*)p_event_data;
    ble_epd_t* p_epd = event->p_epd;

    info_queued = false;
    if(p_epd->config.display_mode==MODE_PICTURE) return;
    bool autonomous=p_epd->config.display_mode==MODE_INFO;
    unsigned policy=(afe_profile()[4]>>1)&7;
#if defined(AFE_LITE)
    if (!panel_enabled || (legacy_upload && uptime_seconds() - legacy_touched < AFE_IMAGE_IDLE_SECONDS)) return;
    if (!autonomous || policy == EXPERIMENTAL_MINUTE) policy = STANDARD_INFO;
#endif
#ifdef AFE_SAVER_RAIL_MV
    if(last_rail_mv && last_rail_mv<AFE_SAVER_RAIL_MV && afe_interval(policy)<900)
        policy=BATTERY_SAVER;
#endif
    uint32_t uptime=uptime_seconds();
    if(afe_picture_active(&picture,uptime)) return;
#if defined(AFE_LITE)
    if (EPD_Faulted() || !afe_due(&lifetime, uptime, policy)) return;
#else
    if(autonomous && EPD_Faulted()) return;
    if(autonomous && !afe_due(&lifetime,uptime,policy)) return;
#endif
    uint32_t started=app_timer_cnt_get();
    EPD_GPIO_Init();
#if defined(AFE_LITE)
    if (EPD_ReadBusy()) {
#else
    if(autonomous && p_epd->config.model_id==SSD1619_420_BWR && EPD_ReadBusy()) {
#endif
        EPD_GPIO_Uninit();
        return;
    }
    uint16_t rail=EPD_ReadVoltage();
    last_rail_mv=rail;
    low_supply=AFE_MIN_RAIL_MV && rail<AFE_MIN_RAIL_MV;
    if(autonomous && low_supply) { EPD_GPIO_Uninit(); return; }
    epd_model_t* epd = epd_init((epd_model_id_t)p_epd->config.model_id);
    gui_data_t data = {
        .mode = (display_mode_t)p_epd->config.display_mode,
        .color = epd->color,
        .width = epd->width,
        .height = epd->height,
        .timestamp = p_epd->config.display_mode == MODE_INFO ? timestamp() : event->timestamp,
        .time_valid = clock_synced,
        .week_start = p_epd->config.week_start,
        .temperature = epd->drv->read_temp(epd),
        .voltage = rail,
    };

    if(!clock_synced) data.mode=MODE_INFO;
    if(data.mode==MODE_INFO) {
        const uint8_t *b=afe_profile();
        uint32_t observed=afe_u32(b+10);
        uint32_t ttl=(b[14]+256u*b[15])*60u;
        data.theme=b[3];
        data.last_sync=last_sync;
        data.hour12=(b[4]&64)!=0;
        data.weather_valid=b[5]!=0;
        data.air_temp=(int8_t)b[6];
        data.humidity=b[7];
        data.rain=b[8];
        data.condition=b[9];
        data.model_time=observed;
        uint32_t now=utc_now();
        data.stale=!clock_synced || now<observed || now-observed>=ttl;
        if(clock_synced && (b[4]&1) && !((b[4]&16) && (data.timestamp%86400<6*3600 || data.timestamp%86400>=22*3600)))
            data.mode=(display_mode_t)afe_next_page(last_page,uptime-page_since,data.weather_valid && !data.stale);
    }
#if defined(AFE_MIN_TEMP_C) && defined(AFE_MAX_TEMP_C)
    if(autonomous && (data.temperature<AFE_MIN_TEMP_C || data.temperature>AFE_MAX_TEMP_C)) {
        epd->drv->sleep(epd);
        EPD_GPIO_Uninit();
        return;
    }
#endif
    uint16_t dev_name_len = sizeof(data.ssid)-1;
    uint32_t err_code = sd_ble_gap_device_name_get((uint8_t*)data.ssid, &dev_name_len);
    if (err_code == NRF_SUCCESS && dev_name_len > 0) data.ssid[dev_name_len] = '\0';

    if(autonomous) {
        uint32_t day=data.timestamp/86400;
        if(policy==DAILY_CALENDAR && clock_synced) data.mode=MODE_CALENDAR;
        if(!force_frame && last_page==data.mode && last_day==day &&
           (data.mode==MODE_CALENDAR || data.mode==MODE_WEATHER)) {
            epd->drv->sleep(epd);
            EPD_GPIO_Uninit();
            return;
        }
        if(last_page!=data.mode) page_since=uptime;
        last_page=data.mode;
        last_day=day;
        force_frame=false;
    }
    frame_hash=2166136261u;
    DrawGUI(&data, autonomous ? write_strip : (buffer_callback)epd->drv->write_image, epd);
    bool refresh=!autonomous || !lifetime.frame_valid || lifetime.frame_crc!=frame_hash;
    if(refresh && !EPD_Faulted()) {
#if defined(AFE_LITE)
        if (EPD_ReadBusy()) { EPD_GPIO_Uninit(); return; }
        afe_started(&lifetime, uptime, data.timestamp / 86400u);
#else
        if(autonomous) afe_started(&lifetime,uptime,data.timestamp/86400);
#endif
        epd->drv->refresh(epd);
        if(autonomous && !EPD_Faulted()) {
            lifetime.frame_valid=true;
            lifetime.frame_crc=frame_hash;
        } else lifetime.frame_valid=false;
    }
    epd->drv->sleep(epd);
    nrf_delay_ms(200);  // for sleep
    EPD_GPIO_Uninit();

    last_duration_ticks=(app_timer_cnt_get()-started)&0xffffff;
    app_feed_wdt();
}

/**@brief Function for handling the @ref BLE_GAP_EVT_CONNECTED event from the S110 SoftDevice.
 *
 * @param[in] p_epd     EPD Service structure.
 * @param[in] p_ble_evt Pointer to the event received from BLE stack.
 */
static void on_connect(ble_epd_t* p_epd, ble_evt_t* p_ble_evt) {
    p_epd->conn_handle = p_ble_evt->evt.gap_evt.conn_handle;
#if defined(AFE_LITE)
    if (!panel_enabled) return;
#endif
    EPD_GPIO_Init();
}

/**@brief Function for handling the @ref BLE_GAP_EVT_DISCONNECTED event from the S110 SoftDevice.
 *
 * @param[in] p_epd     EPD Service structure.
 * @param[in] p_ble_evt Pointer to the event received from BLE stack.
 */
static void on_disconnect(ble_epd_t* p_epd, ble_evt_t* p_ble_evt) {
    UNUSED_PARAMETER(p_ble_evt);
    p_epd->conn_handle = BLE_CONN_HANDLE_INVALID;
    picture.guarded = false;
    profile_reply_pending = false;
    p_epd->is_notification_enabled = false;
#if defined(AFE_LITE)
    if (!panel_enabled) return;
    legacy_upload = false;
    picture_wire = PICTURE_WIRE_UNSET;
    if (EPD_Faulted() || EPD_ReadBusy()) { EPD_GPIO_Uninit(); return; }
#endif
    if (p_epd->epd) {
        p_epd->epd->drv->sleep(p_epd->epd);
        nrf_delay_ms(200);  // for sleep
    }
    EPD_GPIO_Uninit();
}

static void epd_update_display_mode(ble_epd_t* p_epd, display_mode_t mode) {
    if (p_epd->config.display_mode != mode) {
        p_epd->config.display_mode = mode;
        epd_config_write(&p_epd->config);
    }
}

static void epd_send_time(ble_epd_t* p_epd) {
    char buf[20] = {0};
    snprintf(buf, 20, "t=%" PRIu32, timestamp());
    ble_epd_string_send(p_epd, (uint8_t*)buf, strlen(buf));
}

static void epd_send_mtu(ble_epd_t* p_epd) {
    char buf[20] = {0};
    snprintf(buf, sizeof(buf), "mtu=%d rle=1", p_epd->max_data_len);
    ble_epd_string_send(p_epd, (uint8_t*)buf, strlen(buf));
}

static void transaction_ack(ble_epd_t *epd,uint8_t command,uint8_t id,int result) {
    uint8_t reply[]={command,1,id,(uint8_t)result};
    ble_epd_string_send(epd,reply,sizeof(reply));
}

static uint8_t pending_id;
void ble_epd_poll_profile(ble_epd_t *epd) {
    int result=afe_commit_result();
    if(result) {
        if(result==1) force_frame=true;
        if(profile_reply_pending) transaction_ack(epd,0x41,pending_id,result);
        profile_reply_pending=false;
    }
}

static void epd_service_on_write(ble_epd_t* p_epd, uint8_t* p_data, uint16_t length) {
    NRF_LOG_DEBUG("[EPD]: on_write LEN=%d\n", length);
    NRF_LOG_HEXDUMP_DEBUG(p_data, length);
    if (p_data == NULL || length <= 0) return;
#if defined(AFE_LITE)
    if (!panel_enabled) return;
#endif

    uint8_t command=p_data[0];
    if(command!=EPD_CMD_WRITE_IMAGE && command!=0x44 && command!=0x45 && command!=0x42 &&
       afe_picture_active(&picture,uptime_seconds())) return;
    switch (command) {
        case 0x43: {
            if(length!=7 || p_epd->config.model_id!=SSD1619_420_BWR) return;
            uint32_t utc=afe_u32(p_data+1);
            int16_t offset=(int16_t)(p_data[5]+256u*p_data[6]);
            if(utc<946684800 || utc>4102444799u || offset < -840 || offset>840) return;
            clock_synced=true;
            last_sync=utc;
            force_frame=true;
#if defined(AFE_LITE)
            legacy_upload = false;
#endif
            set_timestamp(utc,offset);
            epd_update_display_mode(p_epd,MODE_INFO);
            ble_epd_on_timer(p_epd,timestamp(),true);
            break;
        }
        case 0x42: {
            uint32_t values[]={lifetime.total,lifetime.day==timestamp()/86400 ? lifetime.daily : 0,last_duration_ticks};
            uint8_t page=p_epd->config.display_mode;
            uint8_t out[16]={0x42,1,page==MODE_INFO && last_page ? last_page : page,
                (uint8_t)(low_supply | (EPD_Faulted()<<1) | (clock_synced<<2) | ((page==MODE_INFO)<<3))};
            memcpy(out+4,values,sizeof(values));
            ble_epd_string_send(p_epd,out,sizeof(out));
            break;
        }
        case 0x41: {
            if(length!=20) { transaction_ack(p_epd,0x41,length>2?p_data[2]:0,-1); break; }
            int result=afe_store_profile(p_data);
            if(result) transaction_ack(p_epd,0x41,p_data[2],result);
            else { pending_id=p_data[2]; profile_reply_pending=true; }
            break;
        }
        case EPD_CMD_SET_PINS:
#if !defined(AFE_LITE)
            if (length < 8) return;

            p_epd->config.mosi_pin = p_data[1];
            p_epd->config.sclk_pin = p_data[2];
            p_epd->config.cs_pin = p_data[3];
            p_epd->config.dc_pin = p_data[4];
            p_epd->config.rst_pin = p_data[5];
            p_epd->config.busy_pin = p_data[6];
            p_epd->config.bs_pin = p_data[7];
            if (length > 8) p_epd->config.en_pin = p_data[8];
            epd_config_write(&p_epd->config);

            EPD_GPIO_Uninit();
            EPD_GPIO_Load(&p_epd->config);
            EPD_GPIO_Init();
#endif
            break;

        case 0x44: {
            if(length<2) break;
            uint8_t id=p_data[1];
            if(length==2 && picture.guarded && picture.transaction==id) {
                picture.guarded=false;
                if(p_epd->epd && !EPD_Faulted()) p_epd->epd->drv->sleep(p_epd->epd);
                transaction_ack(p_epd,0x44,id,1);
                break;
            }
            if(length!=6 || p_epd->config.model_id!=SSD1619_420_BWR) {
                transaction_ack(p_epd,0x44,id,-1);
                break;
            }
            if(EPD_Faulted() || EPD_ReadBusy()) {
                transaction_ack(p_epd,0x44,id,-2);
                break;
            }
#if defined(AFE_LITE)
            legacy_upload = false;
#endif
            p_epd->epd=epd_init(SSD1619_420_BWR);
            picture=(afe_picture_t){.crc=UINT32_MAX,.expected=afe_u32(p_data+2),
                .touched=uptime_seconds(),.transaction=id,.guarded=true,.failed=EPD_Faulted()};
            transaction_ack(p_epd,0x44,id,picture.failed ? -2 : 1);
            break;
        }
        case 0x45:
            if(length!=2) break;
            if(!afe_picture_complete(&picture,p_data[1],uptime_seconds()) || !p_epd->epd) {
                if(picture.transaction==p_data[1]) picture.failed=true;
                transaction_ack(p_epd,0x45,p_data[1],-3);
                break;
            }
#if defined(AFE_LITE)
            if (!allow_manual_refresh()) {
#else
            if(EPD_Faulted() || EPD_ReadBusy()) {
#endif
                picture.failed=true;
                transaction_ack(p_epd,0x45,p_data[1],-2);
                break;
            }
            picture.guarded=false;
            lifetime.frame_valid=false;
            p_epd->epd->drv->refresh(p_epd->epd);
            p_epd->epd->drv->sleep(p_epd->epd);
            if(!EPD_Faulted()) epd_update_display_mode(p_epd, MODE_PICTURE);
            transaction_ack(p_epd,0x45,p_data[1],EPD_Faulted() ? -2 : 1);
            break;

        case EPD_CMD_INIT:
#if defined(AFE_LITE)
            if (EPD_Faulted() || EPD_ReadBusy()) break;
            picture_wire = PICTURE_WIRE_UNSET;
            legacy_upload = false;
#endif
            picture.guarded=false;
            p_epd->epd = epd_init((epd_model_id_t)(length > 1 ? p_data[1] : p_epd->config.model_id));
#if defined(AFE_LITE)
            if (!p_epd->epd) break;
            legacy_upload = true;
            legacy_touched = uptime_seconds();
#endif
            if (p_epd->epd->id != p_epd->config.model_id) {
                p_epd->config.model_id = p_epd->epd->id;
                epd_config_write(&p_epd->config);
            }
            epd_send_mtu(p_epd);
            epd_send_time(p_epd);
            break;

        case EPD_CMD_CLEAR:
#if defined(AFE_LITE)
            if (!p_epd->epd || EPD_Faulted() || EPD_ReadBusy()) break;
            if ((length < 2 || p_data[1]) && !allow_manual_refresh()) break;
#endif
            lifetime.frame_valid=false;
            epd_update_display_mode(p_epd, MODE_PICTURE);
            if (p_epd->epd) {
                p_epd->epd->drv->init(p_epd->epd);
                p_epd->epd->drv->clear(p_epd->epd, length > 1 ? p_data[1] : true);
            }
            break;

        case EPD_CMD_SEND_COMMAND:
#if !defined(AFE_LITE)
            if (length < 2) return;
            EPD_WriteCmd(p_data[1]);
#endif
            break;

        case EPD_CMD_SEND_DATA:
#if !defined(AFE_LITE)
            EPD_WriteData(&p_data[1], length - 1);
#endif
            break;

        case EPD_CMD_REFRESH:
            if(picture.guarded) break;
#if defined(AFE_LITE)
            if (!p_epd->epd || !allow_manual_refresh()) break;
            legacy_upload = false;
#endif
            lifetime.frame_valid=false;
            epd_update_display_mode(p_epd, MODE_PICTURE);
            if (p_epd->epd) p_epd->epd->drv->refresh(p_epd->epd);
            break;

        case EPD_CMD_SLEEP:
#if defined(AFE_LITE)
            if (EPD_Faulted() || EPD_ReadBusy()) break;
            legacy_upload = false;
#endif
            if (p_epd->epd) p_epd->epd->drv->sleep(p_epd->epd);
            break;

        case EPD_CMD_SET_TIME: {
            if (length < 5) return;

            NRF_LOG_DEBUG("time: %02x %02x %02x %02x\n", p_data[1], p_data[2], p_data[3], p_data[4]);
            if (length > 5) NRF_LOG_DEBUG("timezone: %d\n", (int8_t)p_data[5]);

            uint32_t utc = ((uint32_t)p_data[1] << 24) | (p_data[2] << 16) | (p_data[3] << 8) | p_data[4];
            int16_t offset = (length > 5 ? (int8_t)p_data[5] : 8) * 60;
#if defined(AFE_LITE)
            if (utc < 946684800u || utc > 4102444799u || offset < -840 || offset > 840 ||
                (length > 6 && p_data[6] > MODE_STATUS)) break;
            legacy_upload = false;
#endif
            force_frame=true;
            clock_synced = true;
            last_sync=utc;
            set_timestamp(utc, offset);
            epd_update_display_mode(p_epd, length > 6 ? (display_mode_t)p_data[6] : MODE_CALENDAR);
            ble_epd_on_timer(p_epd, timestamp(), true);
        } break;

        case EPD_CMD_SET_WEEK_START:
            if (length < 2) return;
            if (p_data[1] < 7 && p_data[1] != p_epd->config.week_start) {
                p_epd->config.week_start = p_data[1];
                epd_config_write(&p_epd->config);
            }
            break;

        case EPD_CMD_WRITE_IMAGE: {
            if (length < 3) return;

            uint8_t flags = p_data[1];
#if defined(AFE_LITE)
            if (!p_epd->epd || EPD_Faulted() || EPD_ReadBusy()) break;
            if (!picture.guarded) {
                uint32_t now = uptime_seconds();
                if (!legacy_upload || now - legacy_touched >= AFE_IMAGE_IDLE_SECONDS ||
                    !afe_picture_decode_flags(&picture_wire, &flags)) break;
                legacy_touched = now;
            }
#endif
            if(picture.guarded) {
                if(!afe_picture_packet(&picture,flags,uptime_seconds())) break;
            } else {
                lifetime.frame_valid=false;
                epd_update_display_mode(p_epd, MODE_PICTURE);
            }
            // BIT 0: black/red, BIT 1: begin, BIT 2: rle
            bool black = (flags & 0x01) == 0;
            bool begin = (flags & 0x02) != 0;
            bool rle = (flags & 0x04) != 0;

            uint16_t data_len = length - 2;
            uint8_t rle_out[UINT8_MAX];
            uint32_t src_pos = 0;

            if (rle) {
                while (src_pos < data_len) {
                    app_feed_wdt();
                    uint32_t out_len = rle_decompress_from(&p_data[2], data_len, &src_pos, rle_out, sizeof(rle_out));
                    if (out_len == 0) {
                        picture.failed=true;
                        break;
                    }
                    if(picture.guarded && !afe_picture_bytes(&picture,black,rle_out,out_len)) break;
                    if (p_epd->epd) p_epd->epd->drv->write_ram(p_epd->epd, begin, black, rle_out, (uint16_t)out_len);
                    begin = false;
                }
            } else {
                if(picture.guarded && !afe_picture_bytes(&picture,black,&p_data[2],data_len)) break;
                if (p_epd->epd) p_epd->epd->drv->write_ram(p_epd->epd, begin, black, &p_data[2], data_len);
            }
        } break;

        case EPD_CMD_SET_CONFIG:
            if (length < 2) return;
#if defined(AFE_LITE)
            if (length > EPD_CONFIG_SIZE + 1u) break;
            epd_config_t next_config = p_epd->config;
            memcpy(&next_config, p_data + 1, length - 1);
            if (memcmp(&next_config, board_pins, sizeof(board_pins)) || next_config.display_mode > MODE_STATUS ||
                next_config.week_start >= 7) break;
            p_epd->config = next_config;
#else
            memcpy(&p_epd->config, &p_data[1], (length - 1 > EPD_CONFIG_SIZE) ? EPD_CONFIG_SIZE : length - 1);
#endif
            epd_config_write(&p_epd->config);
            break;

        case EPD_CMD_SYS_SLEEP:
#if !defined(AFE_LITE)
            sleep_mode_enter();
#endif
            break;

        case EPD_CMD_SYS_RESET:
#if defined(S112)
            nrf_pwr_mgmt_shutdown(NRF_PWR_MGMT_SHUTDOWN_RESET);
#else
            NVIC_SystemReset();
#endif
            break;

        case EPD_CMD_CFG_ERASE:
#if !defined(AFE_LITE)
            epd_config_clear(&p_epd->config);
            nrf_delay_ms(100);  // required
            NVIC_SystemReset();
#endif
            break;

        default:
            break;
    }
}

/**@brief Function for handling the @ref BLE_GATTS_EVT_WRITE event from the S110 SoftDevice.
 *
 * @param[in] p_epd     EPD Service structure.
 * @param[in] p_ble_evt Pointer to the event received from BLE stack.
 */
static void on_write(ble_epd_t* p_epd, ble_evt_t* p_ble_evt) {
    ble_gatts_evt_write_t* p_evt_write = &p_ble_evt->evt.gatts_evt.params.write;

    if ((p_evt_write->handle == p_epd->char_handles.cccd_handle) && (p_evt_write->len == 2)) {
        if (ble_srv_is_notification_enabled(p_evt_write->data)) {
            NRF_LOG_DEBUG("notification enabled\n");
            p_epd->is_notification_enabled = true;
            static uint16_t length = sizeof(epd_config_t);
            NRF_LOG_DEBUG("send epd config\n");
            uint32_t err_code = ble_epd_string_send(p_epd, (uint8_t*)&p_epd->config, length);
            if (err_code != NRF_ERROR_INVALID_STATE) APP_ERROR_CHECK(err_code);
        } else {
            p_epd->is_notification_enabled = false;
        }
    } else if (p_evt_write->handle == p_epd->char_handles.value_handle) {
        epd_service_on_write(p_epd, p_evt_write->data, p_evt_write->len);
    } else {
        // Do Nothing. This event is not relevant for this service.
    }
}

#if defined(S112)
void ble_epd_evt_handler(ble_evt_t const* p_ble_evt, void* p_context) {
    if (p_context == NULL || p_ble_evt == NULL) return;

    ble_epd_t* p_epd = (ble_epd_t*)p_context;
    ble_epd_on_ble_evt(p_epd, (ble_evt_t*)p_ble_evt);
}
#endif

void ble_epd_on_ble_evt(ble_epd_t* p_epd, ble_evt_t* p_ble_evt) {
    if ((p_epd == NULL) || (p_ble_evt == NULL)) {
        return;
    }

    switch (p_ble_evt->header.evt_id) {
        case BLE_GAP_EVT_CONNECTED:
            on_connect(p_epd, p_ble_evt);
            break;

        case BLE_GAP_EVT_DISCONNECTED:
            on_disconnect(p_epd, p_ble_evt);
            break;

        case BLE_GATTS_EVT_WRITE:
            on_write(p_epd, p_ble_evt);
            break;

        default:
            // No implementation needed.
            break;
    }
}

static uint32_t epd_service_init(ble_epd_t* p_epd) {
    ble_uuid_t ble_uuid = {0};
    ble_uuid128_t base_uuid = BLE_UUID_EPD_SVC_BASE;
    ble_add_char_params_t add_char_params;
    uint8_t app_version = APP_VERSION;

    VERIFY_SUCCESS(sd_ble_uuid_vs_add(&base_uuid, &ble_uuid.type));

    ble_uuid.type = ble_uuid.type;
    ble_uuid.uuid = BLE_UUID_EPD_SVC;
    VERIFY_SUCCESS(sd_ble_gatts_service_add(BLE_GATTS_SRVC_TYPE_PRIMARY, &ble_uuid, &p_epd->service_handle));

    memset(&add_char_params, 0, sizeof(add_char_params));
    add_char_params.uuid = BLE_UUID_EPD_CHAR;
    add_char_params.uuid_type = ble_uuid.type;
    add_char_params.max_len = BLE_EPD_MAX_DATA_LEN;
    add_char_params.init_len = sizeof(uint8_t);
    add_char_params.is_var_len = true;
    add_char_params.char_props.notify = 1;
    add_char_params.char_props.write = 1;
    add_char_params.char_props.write_wo_resp = 1;
    add_char_params.read_access = SEC_OPEN;
    add_char_params.write_access = SEC_OPEN;
    add_char_params.cccd_write_access = SEC_OPEN;

    VERIFY_SUCCESS(characteristic_add(p_epd->service_handle, &add_char_params, &p_epd->char_handles));

    memset(&add_char_params, 0, sizeof(add_char_params));
    add_char_params.uuid = BLE_UUID_APP_VER;
    add_char_params.uuid_type = ble_uuid.type;
    add_char_params.max_len = sizeof(uint8_t);
    add_char_params.init_len = sizeof(uint8_t);
    add_char_params.p_init_value = &app_version;
    add_char_params.char_props.read = 1;
    add_char_params.read_access = SEC_OPEN;

    VERIFY_SUCCESS(characteristic_add(p_epd->service_handle, &add_char_params, &p_epd->app_ver_handles));
#if defined(AFE_LITE)
    if (!panel_enabled) return NRF_SUCCESS;
#endif
    uint8_t caps[] = {'A','F','E',1,31};
    ble_gatts_char_handles_t caps_handles;
    add_char_params.uuid = 0x0004;
    add_char_params.max_len = add_char_params.init_len = sizeof(caps);
    add_char_params.p_init_value = caps;
    return characteristic_add(p_epd->service_handle, &add_char_params, &caps_handles);
}

void ble_epd_sleep_prepare(ble_epd_t* p_epd) {
#if defined(AFE_LITE)
    if (!panel_enabled) return;
#endif
    // Turn off led
    EPD_LED_OFF();
    // Prepare wakeup pin
    if (p_epd->config.wakeup_pin != 0xFF) {
        nrf_gpio_cfg_sense_input(p_epd->config.wakeup_pin, NRF_GPIO_PIN_NOPULL, NRF_GPIO_PIN_SENSE_HIGH);
    }
}

uint32_t ble_epd_init(ble_epd_t* p_epd) {
    if (p_epd == NULL) return NRF_ERROR_NULL;

    // Initialize the service structure.
    p_epd->max_data_len = BLE_EPD_MAX_DATA_LEN;
    p_epd->conn_handle = BLE_CONN_HANDLE_INVALID;
    p_epd->is_notification_enabled = false;

    epd_config_init(&p_epd->config);
    epd_config_read(&p_epd->config);
#if defined(AFE_LITE)
    if (NRF_FICR->INFO.PART != 0x52811) return epd_service_init(p_epd);
#endif

    // write default config
    if (epd_config_empty(&p_epd->config)) {
#if defined(AFE_LITE)
        memcpy(&p_epd->config, board_pins, sizeof(board_pins));
#elif defined(S112)
        if (NRF_FICR->INFO.PART == 0x52810) {
            uint8_t cfg[] = EPD_CFG_52810;
            memcpy(&p_epd->config, cfg, sizeof(cfg));
        } else {
            uint8_t cfg[] = EPD_CFG_52811;
            memcpy(&p_epd->config, cfg, sizeof(cfg));
        }
#else
        uint8_t cfg[] = EPD_CFG_DEFAULT;
        memcpy(&p_epd->config, cfg, sizeof(cfg));
#endif
        if (p_epd->config.display_mode == 0xFF) p_epd->config.display_mode = MODE_INFO;
        if (p_epd->config.week_start == 0xFF) p_epd->config.week_start = 0;
        epd_config_write(&p_epd->config);
    }

#if defined(AFE_LITE)
    panel_enabled = memcmp(&p_epd->config, board_pins, sizeof(board_pins)) == 0;
    if (!panel_enabled) return epd_service_init(p_epd);
#endif
    // load config
    EPD_GPIO_Load(&p_epd->config);

    // blink LED on start
    EPD_LED_BLINK();

    // Add the service.
    return epd_service_init(p_epd);
}

uint32_t ble_epd_string_send(ble_epd_t* p_epd, uint8_t* p_string, uint16_t length) {
    if ((p_epd->conn_handle == BLE_CONN_HANDLE_INVALID) || (!p_epd->is_notification_enabled))
        return NRF_ERROR_INVALID_STATE;
    if (length > p_epd->max_data_len) return NRF_ERROR_INVALID_PARAM;

    ble_gatts_hvx_params_t hvx_params;

    memset(&hvx_params, 0, sizeof(hvx_params));

    hvx_params.handle = p_epd->char_handles.value_handle;
    hvx_params.p_data = p_string;
    hvx_params.p_len = &length;
    hvx_params.type = BLE_GATT_HVX_NOTIFICATION;

    return sd_ble_gatts_hvx(p_epd->conn_handle, &hvx_params);
}

void ble_epd_on_timer(ble_epd_t* p_epd, uint32_t timestamp, bool force_update) {
    // Update calendar on 00:00:00, clock on every minute
    if(!force_update && !clock_synced) return;
    if (force_update || (p_epd->config.display_mode == MODE_CALENDAR && timestamp % 86400 == 0) ||
        ((p_epd->config.display_mode == MODE_CLOCK || (clock_synced && p_epd->config.display_mode == MODE_INFO)) && timestamp % 60 == 0)) {
        if (p_epd->config.display_mode == MODE_INFO && info_queued) return;
        epd_gui_update_event_t event = {p_epd, timestamp};
        if (app_sched_event_put(&event, sizeof(event), epd_gui_update) == NRF_SUCCESS)
            info_queued = p_epd->config.display_mode == MODE_INFO;
    }
}
