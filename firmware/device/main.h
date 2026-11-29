#ifndef _MAIN_H_
#define _MAIN_H_

#include <stdint.h>

uint32_t uptime_seconds(void);
uint32_t utc_now(void);
uint32_t timestamp(void);
void set_timestamp(uint32_t utc, int16_t offset_minutes);
void sleep_mode_enter(void);
void app_feed_wdt(void);

#endif
