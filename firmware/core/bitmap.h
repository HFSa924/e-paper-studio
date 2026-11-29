#ifndef AFE_BITMAP_H
#define AFE_BITMAP_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
/* Experimental 400x300 palette RLE. Immutable (count,index) byte pairs. */
typedef void (*afe_row_fn)(void *,uint8_t *,uint8_t *,uint16_t,uint16_t,uint16_t,uint16_t);
static inline bool afe_bitmap(const uint8_t *src,size_t length,afe_row_fn row,void *ctx) {
    if(!src || !row || length%2 || length>240000) return false;
    uint32_t count=0;
    for(size_t i=0;i<length;i+=2) {
        if(!src[i] || src[i+1]>2) return false;
        count+=src[i];
        if(count>120000) return false;
    }
    if(count!=120000) return false;
    uint8_t black[50],red[50];
    unsigned remaining=0,ink=0;
    size_t pos=0;
    for(unsigned y=0;y<300;y++) {
        for(unsigned x=0;x<400;x++) {
            if(!remaining) { remaining=src[pos++]; ink=src[pos++]; }
            remaining--;
            unsigned bit=128u>>(x%8);
            if(x%8==0) black[x/8]=red[x/8]=255;
            if(ink==1) black[x/8]&=~bit;
            if(ink==2) red[x/8]&=~bit;
        }
        row(ctx,black,red,0,y,400,1);
    }
    return true;
}
#endif
