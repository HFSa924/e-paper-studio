#ifndef AFE_PROFILE_H
#define AFE_PROFILE_H
#include <stdint.h>
#include <stdbool.h>
#include <string.h>
/* One ATT write at the default MTU. All multi-byte fields are little-endian. */
typedef union { uint32_t align[5]; uint8_t bytes[20]; } afe_profile_t;
static inline uint32_t afe_u32(const uint8_t *p) {
    return p[0] | (uint32_t)p[1]<<8 | (uint32_t)p[2]<<16 | (uint32_t)p[3]<<24;
}
static inline uint32_t afe_crc_update(uint32_t crc,const uint8_t *p,unsigned n) {
    while(n--) {
        crc ^= *p++;
        for(unsigned bit=0;bit<8;bit++) crc=(crc>>1)^((0u-(crc&1))&0xedb88320u);
    }
    return crc;
}
static inline uint32_t afe_crc(const uint8_t *p,unsigned n) {
    return ~afe_crc_update(UINT32_MAX,p,n);
}
static inline bool afe_profile_valid(const afe_profile_t *p) {
    const uint8_t *b=p->bytes;
    return b[0]==0x41 && b[1]==1 && b[3]<=2 && !(b[4]&0xa0) && (b[4]&15)<12 && b[5]<=1 &&
        (!b[5] || (b[7]<=100 && b[8]<=100 && b[9]<=99 && afe_u32(b+10)>0 &&
        (b[14] || b[15]))) && afe_crc(b,16)==afe_u32(b+16);
}
typedef struct {
    uint32_t magic,generation;
    afe_profile_t profile;
    uint32_t crc;
} afe_record_t;
static inline bool afe_record_valid(const afe_record_t *r) {
    return r->magic==0x31454641u && afe_profile_valid(&r->profile) &&
        r->crc==afe_crc((const uint8_t *)r,28);
}
/* A protected refresh may extend dwell. Advance at most one page per dispatch. */
static inline unsigned afe_next_page(unsigned current,uint32_t elapsed,bool weather_ok) {
    if(current==3) return elapsed>=300 ? 1 : 3;
    if(current==1) return elapsed>=120 ? (weather_ok?4:3) : 1;
    if(current==4 && weather_ok && elapsed<120) return 4;
    return 3;
}
#endif
