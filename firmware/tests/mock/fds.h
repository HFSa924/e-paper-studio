#pragma once
#include <stdint.h>
typedef unsigned ret_code_t;
typedef struct {unsigned record_id;} fds_record_desc_t;
typedef struct {unsigned page;} fds_find_token_t;
typedef struct {uint32_t length_words;} header_t;
typedef struct {const void *p_data; const header_t *p_header;} fds_flash_record_t;
typedef struct {unsigned file_id,key; struct {const void *p_data;unsigned length_words;} data;} fds_record_t;
typedef struct {unsigned id,result;struct {unsigned file_id;} write;} fds_evt_t;
enum {NRF_SUCCESS,FDS_ERR_NOT_FOUND,FDS_ERR_NO_SPACE_IN_FLASH};
enum {FDS_EVT_INIT,FDS_EVT_WRITE,FDS_EVT_UPDATE};
int fds_register(void (*)(const fds_evt_t *));
int fds_init(void);
int fds_record_find(unsigned,unsigned,fds_record_desc_t *,fds_find_token_t *);
int fds_record_open(fds_record_desc_t *,fds_flash_record_t *);
int fds_record_close(fds_record_desc_t *);
int fds_record_write(fds_record_desc_t *,fds_record_t *);
int fds_record_update(fds_record_desc_t *,fds_record_t *);
int fds_record_delete(fds_record_desc_t *);
int fds_gc(void);
