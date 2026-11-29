#ifndef AFE_JOURNAL_H
#define AFE_JOURNAL_H
#include <stdint.h>
#include <stdbool.h>

#define AFE_PAYLOAD_MAX 160
#define AFE_SLOT_SIZE (16 + AFE_PAYLOAD_MAX + 4)
typedef struct {
    void *ctx;
    bool (*read)(void *, unsigned, uint8_t *, unsigned);
    bool (*erase)(void *, unsigned);
    bool (*program)(void *, unsigned, unsigned, const uint8_t *, unsigned);
} afe_flash_t;
/* Each slot must occupy a separate erase unit. Caller serializes transactions. */
int afe_load(const afe_flash_t *, uint8_t *payload, unsigned *len, uint32_t *generation);
bool afe_save(const afe_flash_t *, const uint8_t *, unsigned);
#endif
