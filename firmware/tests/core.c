#include "journal.h"
#include "profile.h"
#include "lifetime.h"
#include "bitmap.h"
#include "time_engine.h"
#include <assert.h>
#include <string.h>
#include <stdio.h>
static uint8_t flash[2][AFE_SLOT_SIZE];
static int budget,writes;
static bool read_slot(void *ctx,unsigned s,uint8_t *p,unsigned n) {
    (void)ctx; memcpy(p,flash[s],n); return true;
}
static bool erase_slot(void *ctx,unsigned s) {
    (void)ctx; writes++; memset(flash[s],255,AFE_SLOT_SIZE); return true;
}
static bool program(void *ctx,unsigned s,unsigned offset,const uint8_t *p,unsigned n) {
    (void)ctx; assert(offset+n<=AFE_SLOT_SIZE);
    while(n--) {
        if(!budget--) return false;
        flash[s][offset++] &= *p++;
    }
    return true;
}
int main(void) {
    afe_flash_t hal={NULL,read_slot,erase_slot,program};
    uint8_t out[AFE_PAYLOAD_MAX];
    unsigned n;
    uint32_t generation;
    for(int cut=0;cut<=23;cut++) {
        memset(flash,255,sizeof flash);
        budget=100;
        assert(afe_save(&hal,(const uint8_t *)"old",3));
        budget=cut;
        bool committed=afe_save(&hal,(const uint8_t *)"new",3);
        assert(committed==(cut==23));
        assert(afe_load(&hal,out,&n,&generation)>=0 && n==3);
        assert(!memcmp(out,committed?"new":"old",3));
        int before=writes;
        assert(afe_save(&hal,out,n) && writes==before);
    }
    flash[1][12]^=1;
    assert(afe_load(&hal,out,&n,&generation)==0 && generation==1);
    afe_time_t clock={.utc=1795941240,.last_tick=0xf00000,.valid=true};
    uint32_t start=clock.utc;
    unsigned frames=0;
    for(unsigned second=1;second<=72*3600;second++) {
        afe_sample(&clock,(clock.last_tick+16384)&0xffffff,16384);
        assert(clock.utc==start+second);
        if(clock.utc%60==0) frames++;
    }
    assert(frames==4320);
    afe_lifetime_t limiter={0};
    unsigned busy_until=0,shown=0,page_since=0,latest=0;
    for(unsigned second=0;second<72*3600;second++) {
        if(second%60==0) latest=second;
        if(second<busy_until || !afe_due(&limiter,second,STANDARD_INFO)) continue;
        unsigned next=afe_next_page(shown,second-page_since,second<3600);
        if(next!=shown) page_since=second;
        shown=next;
        assert(shown!=4 || second<3600);
        assert(second-latest<60);
        assert(!limiter.started || second-limiter.last_start>=300);
        afe_started(&limiter,second,second/86400);
        busy_until=second+(limiter.total%11==0?372:28);
    }
    assert(limiter.day==2 && limiter.total>800 && limiter.total<865);
    printf("72h Mock BUSY rotation: %u full refresh attempts, %u on last day\n",
           (unsigned)limiter.total,(unsigned)limiter.daily);
    assert(afe_interval(EXPERIMENTAL_MINUTE)==60 && afe_interval(BATTERY_SAVER)==900);
    afe_profile_t packet={0};
    packet.bytes[0]=0x41; packet.bytes[1]=1;
    uint32_t crc=afe_crc(packet.bytes,16);
    for(unsigned i=0;i<4;i++) packet.bytes[16+i]=crc>>(8*i);
    assert(afe_profile_valid(&packet));
    packet.bytes[3]=3;
    assert(!afe_profile_valid(&packet));
    puts("72h RTC and minute boundaries passed; interrupted journal writes passed");
}
