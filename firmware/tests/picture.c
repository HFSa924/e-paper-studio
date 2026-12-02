#include "picture_upload.h"
#include <assert.h>
#include <stdio.h>

static uint8_t plane[2][AFE_PANEL_BYTES];

static afe_picture_t start(uint32_t expected, uint32_t time) {
    return (afe_picture_t){.crc=UINT32_MAX,.expected=expected,.touched=time,
        .transaction=7,.guarded=true};
}

int main(void) {
#if defined(AFE_LITE)
    afe_picture_wire_t protocol = PICTURE_WIRE_UNSET;
    uint8_t legacy[] = {0x0f, 0xff, 0x00, 0xf0};
    const uint8_t modern[] = {2, 0, 3, 1};
    for (unsigned i = 0; i < sizeof(legacy); ++i) {
        assert(afe_picture_decode_flags(&protocol, &legacy[i]));
        assert(legacy[i] == modern[i]);
    }
    uint8_t invalid = 2;
    assert(!afe_picture_decode_flags(&protocol, &invalid)); // an old client can't switch mid-upload
    protocol = PICTURE_WIRE_UNSET;
    for (unsigned i = 0; i < sizeof(modern); ++i) {
        uint8_t flags = modern[i] | 4u;
        assert(afe_picture_decode_flags(&protocol, &flags));
        assert(flags == (modern[i] | 4u));
    }
    invalid = 0xff;
    assert(!afe_picture_decode_flags(&protocol, &invalid));
    puts("Lite upload: old and current BLE plane flags passed");
#endif
    for (unsigned x=0;x<AFE_PANEL_BYTES;x++) {
        plane[0][x]=(uint8_t)x;
        plane[1][x]=(uint8_t)(x>>3);
    }
    uint32_t expected=afe_crc((const uint8_t *)plane,sizeof plane);
    afe_picture_t picture=start(expected,100);
    assert(!afe_picture_packet(&picture,3,101)); // red starts before black
    assert(!afe_picture_complete(&picture,7,101));
    picture=start(expected,100);
    assert(!afe_picture_packet(&picture,2,120)); // deadline even across counter rollover
    picture=start(expected,UINT32_MAX-3);
    assert(afe_picture_packet(&picture,2,4));
    assert(afe_picture_bytes(&picture,true,plane[0],AFE_PANEL_BYTES));
    assert(afe_picture_packet(&picture,7,4)); // start red with compressed flag
    assert(!afe_picture_bytes(&picture,false,plane[1],AFE_PANEL_BYTES+1));
    assert(!afe_picture_complete(&picture,7,4));
    picture=start(expected,100);
    for (unsigned color=0;color<2;color++) {
        for (unsigned offset=0;offset<AFE_PANEL_BYTES;offset+=242) {
            unsigned size=AFE_PANEL_BYTES-offset;
            if (size>242) size=242;
            assert(afe_picture_packet(&picture,color|(offset==0?2u:0u),103));
            assert(afe_picture_bytes(&picture,color==0,plane[color]+offset,size));
        }
    }
    assert(afe_picture_complete(&picture,7,103));
    assert(!afe_picture_complete(&picture,8,103));
    assert(!afe_picture_complete(&picture,7,123));
    picture.expected^=1;
    assert(!afe_picture_complete(&picture,7,103));
    puts("Guarded upload: plane order, full lengths, timeout, transaction and CRC passed");
}
