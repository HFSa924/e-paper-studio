#include "journal.h"
#include <string.h>
static uint32_t word(const uint8_t *p) {
    return p[0] | (uint32_t)p[1]<<8 | (uint32_t)p[2]<<16 | (uint32_t)p[3]<<24;
}
static void put(uint8_t *p,uint32_t v) {
    for(unsigned i=0;i<4;i++) p[i]=(uint8_t)(v>>(8*i));
}
static uint32_t crc(const uint8_t *p,unsigned n) {
    uint32_t v=UINT32_MAX;
    while(n--) {
        v ^= *p++;
        for(unsigned i=0;i<8;i++) v=(v>>1) ^ ((0u-(v&1)) & 0xedb88320u);
    }
    return ~v;
}
int afe_load(const afe_flash_t *f,uint8_t *out,unsigned *len,uint32_t *gen) {
    uint8_t raw[AFE_SLOT_SIZE];
    int selected=-1;
    for(unsigned slot=0;slot<2;slot++) {
        if(!f->read(f->ctx,slot,raw,sizeof(raw))) return -2;
        unsigned n=word(raw+8);
        if(memcmp(raw,"AFE1",4) || n>AFE_PAYLOAD_MAX ||
           memcmp(raw+sizeof(raw)-4,"DONE",4) || crc(raw,12+n)!=word(raw+12+n)) continue;
        uint32_t g=word(raw+4);
        if(selected>=0 && (uint32_t)(g-*gen)>=0x80000000u) continue;
        selected=(int)slot;
        *len=n;
        *gen=g;
        memcpy(out,raw+12,n);
    }
    return selected;
}
bool afe_save(const afe_flash_t *f,const uint8_t *data,unsigned n) {
    if(n>AFE_PAYLOAD_MAX) return false;
    uint8_t raw[AFE_SLOT_SIZE],old[AFE_PAYLOAD_MAX];
    unsigned size=0;
    uint32_t generation=0;
    int current=afe_load(f,old,&size,&generation);
    if(current==-2) return false;
    if(current>=0 && size==n && !memcmp(old,data,n)) return true;
    unsigned target=current==0 ? 1 : 0;
    memcpy(raw,"AFE1",4);
    put(raw+4,generation+1);
    put(raw+8,n);
    memcpy(raw+12,data,n);
    put(raw+12+n,crc(raw,12+n));
    return f->erase(f->ctx,target) && f->program(f->ctx,target,0,raw,16+n) &&
        f->program(f->ctx,target,AFE_SLOT_SIZE-4,(const uint8_t *)"DONE",4);
}
