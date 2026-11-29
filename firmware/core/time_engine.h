#ifndef AFE_TIME_ENGINE_H
#define AFE_TIME_ENGINE_H
#include <stdint.h>
#include <stdbool.h>

/* Sample the 24-bit RTC at least once per wrap. Hz follows the RTC prescaler. */
typedef struct {
    uint32_t last_tick, fraction, utc;
    int16_t offset_minutes;
    bool valid;
} afe_time_t;

static inline void afe_sample(afe_time_t *clock, uint32_t tick, uint32_t hz) {
    uint32_t elapsed = (tick - clock->last_tick) & 0xffffffu;
    clock->last_tick = tick;
    clock->fraction += elapsed;
    clock->utc += clock->fraction / hz;
    clock->fraction %= hz;
}
static inline uint32_t afe_local(const afe_time_t *clock) {
    return clock->utc + (int32_t)clock->offset_minutes * 60;
}
#endif
