/* Compile the actual device storage adapter; replace only Nordic calls. */
#include <assert.h>
#include <stdio.h>
#include "../build/EPD/EPD_config.c"

static uint8_t slots[3][32];
static header_t headers[3];
static unsigned writing;
static const void *source;
static void (*callback)(const fds_evt_t *);
int fds_register(void (*fn)(const fds_evt_t *)) { callback=fn; return 0; }
int fds_init(void) { callback(&(fds_evt_t){.id=FDS_EVT_INIT}); return 0; }
int fds_gc(void) { return 0; }
void sd_app_evt_wait(void) { assert(0); }
void app_sched_execute(void) {}
void app_sched_event_put(void *p,unsigned n,void (*fn)(void *,unsigned short)) { fn(p,n); }
int fds_record_find(unsigned file,unsigned key,fds_record_desc_t *d,fds_find_token_t *t) {
    (void)t;
    d->record_id=key;
    return file==PROFILE_FILE && headers[key].length_words ? 0 : FDS_ERR_NOT_FOUND;
}
int fds_record_open(fds_record_desc_t *d,fds_flash_record_t *flash) {
    flash->p_data=slots[d->record_id];
    flash->p_header=&headers[d->record_id];
    return 0;
}
int fds_record_close(fds_record_desc_t *d) { (void)d;return 0; }
int fds_record_delete(fds_record_desc_t *d) { headers[d->record_id].length_words=0;return 0; }
int fds_record_write(fds_record_desc_t *d,fds_record_t *record) {
    (void)d;
    assert(record->file_id==PROFILE_FILE && record->data.length_words==8);
    writing=record->key;
    source=record->data.p_data;
    return 0;
}
int fds_record_update(fds_record_desc_t *d,fds_record_t *r) { return fds_record_write(d,r); }
static void reboot(void) {
    memset(&current,0,sizeof(current));
    memset(&pending,0,sizeof(pending));
    profile_busy=init_done=false;
    profile_result=0;
    epd_config_init(NULL);
}
static void seal(afe_profile_t *p) {
    uint32_t crc=afe_crc(p->bytes,16);
    for(unsigned i=0;i<4;i++) p->bytes[16+i]=crc>>(8*i);
}
int main(void) {
    afe_profile_t p={0};
    p.bytes[0]=0x41;p.bytes[1]=1;p.bytes[3]=1;seal(&p);
    reboot();
    assert(afe_store_profile(p.bytes)==0);
    assert(afe_store_profile(p.bytes)==-2);
    memcpy(slots[writing],source,32);headers[writing].length_words=8;
    callback(&(fds_evt_t){.id=FDS_EVT_WRITE,.write.file_id=PROFILE_FILE});
    assert(afe_commit_result()==1 && afe_profile()[3]==1);
    p.bytes[2]++;seal(&p);
    assert(afe_store_profile(p.bytes)==1);
    p.bytes[3]=2;seal(&p);
    for(unsigned cut=0;cut<=32;cut++) {
        reboot();
        assert(afe_profile()[3]==1 && afe_store_profile(p.bytes)==0);
        memset(slots[writing],255,32);
        memcpy(slots[writing],source,cut);
        headers[writing].length_words=8;
        reboot();
        assert(afe_profile()[3]==(cut==32?2:1));
    }
    puts("Actual FDS adapter: 33 interrupted-record boundaries, generation fallback and idempotent retry passed");
}
