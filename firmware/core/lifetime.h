#ifndef AFE_LIFETIME_H
#define AFE_LIFETIME_H
#include <stdbool.h>
#include <stdint.h>
typedef enum {
    STANDARD_INFO, EXPERIMENTAL_MINUTE, BATTERY_SAVER, PHOTO_30, PHOTO_60, DAILY_CALENDAR
} afe_policy_t;
static inline unsigned afe_interval(unsigned profile) {
    static const uint16_t minutes[]={5,1,15,30,60,1440};
    return 60u*minutes[profile<6?profile:0];
}
typedef struct {
    uint32_t last_start,total,daily,day;
    uint32_t frame_crc;
    bool started,frame_valid;
} afe_lifetime_t;
static inline bool afe_due(const afe_lifetime_t *state,uint32_t uptime,unsigned profile) {
    return !state->started || uptime-state->last_start>=afe_interval(profile);
}
static inline void afe_started(afe_lifetime_t *state,uint32_t uptime,uint32_t day) {
    state->started=true;
    state->last_start=uptime;
    if(day!=state->day) { state->day=day; state->daily=0; }
    state->total++;
    state->daily++;
}
#endif
