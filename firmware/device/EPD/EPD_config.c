#include "EPD_config.h"

#include <string.h>

#include "app_scheduler.h"
#include "fds.h"
#include "profile.h"
#include "nrf_soc.h"
#include "nordic_common.h"
#include "nrf_log.h"

#define CONFIG_FILE_ID 0x0000
#define CONFIG_REC_KEY 0x0001

/* Distinct from file 0 containing the legacy hardware pin mapping. */
#define PROFILE_FILE 0x4146
static afe_record_t current, pending;
static volatile bool profile_busy, init_done;
static volatile ret_code_t init_result;
static volatile int profile_result;
/* Nordic consumes the source asynchronously, in whole words. */
static uint32_t config_words[4];
static epd_config_t next_config;
static bool config_busy,config_queued;

const uint8_t *afe_profile(void) { return current.profile.bytes; }
int afe_commit_result(void) {
    int result=profile_result;
    profile_result=0;
    return result;
}
int afe_store_profile(const uint8_t *bytes) {
    if (profile_busy || profile_result) return -2;
    memcpy(pending.profile.bytes, bytes, sizeof(pending.profile));
    if (!afe_profile_valid(&pending.profile)) return -1;
    if (current.profile.bytes[0]==0x41 && !memcmp(pending.profile.bytes+3,current.profile.bytes+3,13)) return 1;
    fds_record_desc_t desc;
    fds_find_token_t token={0};
    fds_record_t record={0};
    record.file_id=PROFILE_FILE;
    pending.magic=0x31454641u;
    pending.generation=current.generation+1;
    pending.crc=afe_crc((const uint8_t *)&pending,28);
    record.key=1+(pending.generation&1);
#ifdef S112
    record.data.p_data=&pending;
    record.data.length_words=sizeof(pending)/4;
#else
    fds_record_chunk_t chunk={.p_data=&pending,.length_words=sizeof(pending)/4};
    record.data.p_chunks=&chunk;
    record.data.num_chunks=1;
#endif
    profile_busy=true;
    ret_code_t found=fds_record_find(PROFILE_FILE,record.key,&desc,&token);
    ret_code_t ret=found==NRF_SUCCESS ? fds_record_update(&desc,&record) :
        found==FDS_ERR_NOT_FOUND ? fds_record_write(&desc,&record) : found;
    if (ret!=NRF_SUCCESS) {
        profile_busy=false;
        if(ret==FDS_ERR_NO_SPACE_IN_FLASH) fds_gc();
        return -3;
    }
    return 0;
}

static void fds_evt_handler(fds_evt_t const* const p_fds_evt) {
    if(p_fds_evt->id==FDS_EVT_INIT) {
        init_result=p_fds_evt->result;
        init_done=true;
    } else if((p_fds_evt->id==FDS_EVT_WRITE || p_fds_evt->id==FDS_EVT_UPDATE) &&
        p_fds_evt->write.file_id==PROFILE_FILE) {
        if(p_fds_evt->result==NRF_SUCCESS) current=pending;
        profile_result=p_fds_evt->result==NRF_SUCCESS ? 1 : -3;
        profile_busy=false;
    }
    if((p_fds_evt->id==FDS_EVT_WRITE || p_fds_evt->id==FDS_EVT_UPDATE) &&
       p_fds_evt->write.file_id==CONFIG_FILE_ID) {
        config_busy=false;
        if(config_queued) { config_queued=false; epd_config_write(&next_config); }
    }
    NRF_LOG_DEBUG("fds evt: id=%d result=%d\n", p_fds_evt->id, p_fds_evt->result);
}

static void run_fds_gc(void* p_event_data, uint16_t event_size) {
    NRF_LOG_DEBUG("run garbage collection (fds_gc)\n");
    fds_gc();
}

void epd_config_init(epd_config_t* cfg) {
    ret_code_t ret;

    ret = fds_register(fds_evt_handler);
    if (ret != NRF_SUCCESS) {
        NRF_LOG_ERROR("fds_register failed, code=%d\n", ret);
        return;
    }

    ret = fds_init();
    if (ret != NRF_SUCCESS) {
        NRF_LOG_ERROR("fds_init failed, code=%d\n", ret);
        return;
    }

    while (!init_done) {
        app_sched_execute();
        if(!init_done) sd_app_evt_wait();
    }
    if(init_result!=NRF_SUCCESS) return;
    fds_record_desc_t desc;
    for(unsigned key=1;key<=2;key++) {
        fds_find_token_t token={0};
        fds_flash_record_t flash;
        if(fds_record_find(PROFILE_FILE,key,&desc,&token)!=NRF_SUCCESS ||
           fds_record_open(&desc,&flash)!=NRF_SUCCESS) continue;
#ifdef S112
        unsigned words=flash.p_header->length_words;
#else
        unsigned words=flash.p_header->tl.length_words;
#endif
        if(words==sizeof(pending)/4) {
            memcpy(&pending,flash.p_data,sizeof(pending));
            if(afe_record_valid(&pending) && (!current.magic ||
                (int32_t)(pending.generation-current.generation)>0)) current=pending;
        }
        fds_record_close(&desc);
    }
    run_fds_gc(NULL, 0);
}

void epd_config_read(epd_config_t* cfg) {
    fds_flash_record_t flash_record;
    fds_record_desc_t record_desc;
    fds_find_token_t ftok;

    memset(cfg, 0xFF, sizeof(epd_config_t));
    memset(&ftok, 0x00, sizeof(fds_find_token_t));

    if (fds_record_find(CONFIG_FILE_ID, CONFIG_REC_KEY, &record_desc, &ftok) != NRF_SUCCESS) {
        NRF_LOG_DEBUG("epd_config_load: record not found\n");
        return;
    }
    if (fds_record_open(&record_desc, &flash_record) != NRF_SUCCESS) {
        NRF_LOG_ERROR("epd_config_load: record open failed!");
        return;
    }
#ifdef S112
    uint32_t record_len = flash_record.p_header->length_words * sizeof(uint32_t);
#else
    uint32_t record_len = flash_record.p_header->tl.length_words * sizeof(uint32_t);
#endif
    memcpy(cfg, flash_record.p_data, MIN(sizeof(epd_config_t), record_len));
    fds_record_close(&record_desc);
}

void epd_config_write(epd_config_t* cfg) {
    if(config_busy) {
        next_config=*cfg;
        config_queued=true;
        return;
    }
    memcpy(config_words,cfg,sizeof(*cfg));
    config_busy=true;
    ret_code_t ret;
    fds_record_t record;
    fds_record_desc_t record_desc;
    fds_find_token_t ftok;

    record.file_id = CONFIG_FILE_ID;
    record.key = CONFIG_REC_KEY;
#ifdef S112
    record.data.p_data = config_words;
    record.data.length_words = BYTES_TO_WORDS(sizeof(epd_config_t));
#else
    fds_record_chunk_t record_chunk;
    record_chunk.p_data = config_words;
    record_chunk.length_words = BYTES_TO_WORDS(sizeof(epd_config_t));
    record.data.p_chunks = &record_chunk;
    record.data.num_chunks = 1;
#endif

    memset(&ftok, 0x00, sizeof(fds_find_token_t));
    ret = fds_record_find(CONFIG_FILE_ID, CONFIG_REC_KEY, &record_desc, &ftok);
    if (ret == NRF_SUCCESS)
        ret = fds_record_update(&record_desc, &record);
    else
        ret = fds_record_write(&record_desc, &record);

    if (ret != NRF_SUCCESS) {
        config_busy=false;
        NRF_LOG_ERROR("epd_config_save: record write/update failed, code=%d\n", ret);
        if (ret == FDS_ERR_NO_SPACE_IN_FLASH) app_sched_event_put(NULL, 0, run_fds_gc);
    }
}

void epd_config_clear(epd_config_t* cfg) {
    ret_code_t ret;
    fds_record_desc_t record_desc;
    fds_find_token_t ftok;

    memset(&ftok, 0x00, sizeof(fds_find_token_t));
    if (fds_record_find(CONFIG_FILE_ID, CONFIG_REC_KEY, &record_desc, &ftok) != NRF_SUCCESS) {
        NRF_LOG_DEBUG("epd_config_clear: record not found\n");
        return;
    }

    ret = fds_record_delete(&record_desc);
    if (ret != NRF_SUCCESS) {
        NRF_LOG_ERROR("fds_record_delete failed, code=%d\n", ret);
    }
}

bool epd_config_empty(epd_config_t* cfg) {
    for (uint8_t i = 0; i < EPD_CONFIG_SIZE; i++) {
        if (((uint8_t*)cfg)[i] != 0xFF) return false;
    }
    return true;
}
