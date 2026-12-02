#ifndef AFE_PICTURE_UPLOAD_H
#define AFE_PICTURE_UPLOAD_H
#include "profile.h"
#include "hardware_profile.h"

#define AFE_IMAGE_IDLE_SECONDS 20u
#if defined(AFE_LITE)
typedef enum { PICTURE_WIRE_UNSET, PICTURE_WIRE_V19, PICTURE_WIRE_MODERN } afe_picture_wire_t;

/* v1.9 black starts at 0x0f. 0x00 starts an old red-only upload or continues modern black. */
static inline bool afe_picture_decode_flags(afe_picture_wire_t *wire, uint8_t *flags) {
    if (*wire == PICTURE_WIRE_UNSET) {
        if (*flags == 0x0f || *flags == 0) *wire = PICTURE_WIRE_V19;
        else if (*flags >= 2 && *flags <= 7 && (*flags & 2)) *wire = PICTURE_WIRE_MODERN;
        else return false;
    }
    if (*wire == PICTURE_WIRE_MODERN) return *flags <= 7;
    switch (*flags) {
        case 0x0f: *flags = 2; return true;
        case 0xff: *flags = 0; return true;
        case 0x00: *flags = 3; return true;
        case 0xf0: *flags = 1; return true;
        default: return false;
    }
}
#endif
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
