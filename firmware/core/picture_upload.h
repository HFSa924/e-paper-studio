#ifndef AFE_PICTURE_UPLOAD_H
#define AFE_PICTURE_UPLOAD_H
#include "profile.h"
#include "hardware_profile.h"

#define AFE_IMAGE_IDLE_SECONDS 20u
typedef struct {
    uint32_t crc, expected, touched;
    uint16_t received;
    uint8_t transaction;
    bool guarded, failed;
} afe_picture_t;

static inline bool afe_picture_active(const afe_picture_t *upload, uint32_t now) {
    return upload->guarded && !upload->failed && now - upload->touched < AFE_IMAGE_IDLE_SECONDS;
}

static inline bool afe_picture_packet(afe_picture_t *upload, unsigned flags, uint32_t now) {
    unsigned received = upload->received;
    bool black = received < AFE_PANEL_BYTES;
    bool begin = received == 0 || received == AFE_PANEL_BYTES;
    bool valid = afe_picture_active(upload, now) && received < 2 * AFE_PANEL_BYTES &&
                 (flags & ~4u) == ((!black) | (begin ? 2u : 0u));
    if (valid) upload->touched = now;
    else upload->failed = true;
    return valid;
}

static inline bool afe_picture_bytes(afe_picture_t *upload, bool black, const uint8_t *data, unsigned length) {
    if (length > (black ? AFE_PANEL_BYTES : 2 * AFE_PANEL_BYTES) - upload->received) {
        upload->failed = true;
        return false;
    }
    upload->received += length;
    upload->crc = afe_crc_update(upload->crc, data, length);
    return true;
}

static inline bool afe_picture_complete(const afe_picture_t *upload, unsigned id, uint32_t now) {
    return afe_picture_active(upload, now) && upload->transaction == id &&
           upload->received == 2 * AFE_PANEL_BYTES && ~upload->crc == upload->expected;
}
#endif
