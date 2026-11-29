#include "GUI.h"
#include "core/bitmap.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

/* Stream one palette index per pixel to the PNG encoder in scan order. */
static void strip(void *arg,uint8_t *black,uint8_t *red,uint16_t x,uint16_t y,uint16_t w,uint16_t h) {
    unsigned *rows=arg;
    assert(x==0 && y==*rows && w==400 && y+h<=300);
    for(unsigned i=0;i<w*h;i++) {
        unsigned mask=128u>>(i%8);
        putchar(!(red[i/8]&mask) ? 2 : !(black[i/8]&mask));
    }
    *rows+=h;
}
int main(int argc,char **argv) {
    if(argc!=2) return 2;
    gui_data_t d={.mode=MODE_INFO,.color=2,.width=400,.height=300,.timestamp=1795941240,
        .voltage=2980,.time_valid=true,.weather_valid=true,.air_temp=23,.humidity=71,.rain=25,.condition=3,.model_time=1795941000,.last_sync=1795941000,
        .ssid="TEST",.location="HK"};
    if(!strcmp(argv[1],"weather")) {d.mode=MODE_WEATHER;d.model_time=1795941000;d.condition=3;}
    if(!strcmp(argv[1],"status")) d.mode=MODE_STATUS;
    if(!strcmp(argv[1],"dark")) d.theme=1;
    if(!strcmp(argv[1],"hybrid")) d.theme=2;
    if(!strcmp(argv[1],"invalid")) d.time_valid=false;
    if(!strcmp(argv[1],"offline")) d.weather_valid=false;
    if(!strcmp(argv[1],"month")) d.mode=MODE_CALENDAR;
    if(!strcmp(argv[1],"digital")) d.mode=MODE_CLOCK;
    unsigned rows=0;
    if(!strcmp(argv[1],"radar")) {
        FILE *asset=fopen("tests/radar.rle","rb");
        uint8_t compressed[8192]; /* Host file fixture only. */
        assert(asset);
        size_t len=fread(compressed,1,sizeof(compressed),asset);
        assert(feof(asset));
        fclose(asset);
        assert(afe_bitmap(compressed,len,strip,&rows));
    } else DrawGUI(&d,strip,&rows);
    assert(rows==300);
}
