#include "c.h"
#include "doom/doomgeneric.h"
#include "doom/doomkeys.h"
#include "doom/doomstat.h"
#include "doom/i_video.h"
#include "doom/d_loop.h"
#include "display.h"
static int trace;
static int fb=-1,kbd=-1;
_Static_assert(SCREENWIDTH * SCREENHEIGHT == SHEET_PIXELS, "display size");
_Alignas(8) static struct indexed_frame frame;
static unsigned held;
static const unsigned char keys[]={0,KEY_UPARROW,KEY_DOWNARROW,KEY_LEFTARROW,KEY_RIGHTARROW,KEY_FIRE,KEY_USE,KEY_ENTER,KEY_ESCAPE,'y','n'};
void DG_Init(void){
  DG_ScreenBuffer = frame.pixels;
  fb=open("/dev/fb0",O_WRONLY);kbd=open("/dev/kbd",O_RDONLY);if(fb<0||kbd<0){fprintf(stderr,"doom: missing display/input devices\n");exit(1);}}
void DG_DrawFrame(void){
  for (int i = 0; i < 256; i++) {
    frame.palette[i][0] = colors[i].r;
    frame.palette[i][1] = colors[i].g;
    frame.palette[i][2] = colors[i].b;
    frame.palette[i][3] = 255;
  }
  if (write(fb, &frame, sizeof frame) != sizeof frame) {
    fprintf(stderr, "doom: framebuffer write failed\n");
    exit(1);
  }
  if(trace && gamestate==GS_LEVEL && players[0].mo){
    mobj_t *p=players[0].mo;
    printf("level %d %d %d %d %d %u %d\n",gameepisode,gamemap,leveltime,p->x,p->y,p->angle,players[0].ammo[0]);
  }
}
void DG_SleepMs(uint32_t n){usleep(n*1000);}
uint32_t DG_GetTicksMs(void){struct timeval t;gettimeofday(&t,0);return t.tv_sec*1000+t.tv_usec/1000;}
int DG_GetKey(int*pressed,unsigned char*key){
  static unsigned release;
  for(;;){
    if(release)for(unsigned k=1;k<sizeof keys;k++)if(release&(1u<<(k-1))){release&=~(1u<<(k-1));*pressed=0;*key=keys[k];return 1;}
    struct{uint32_t seq;uint16_t key;uint8_t down,reset;}e;
    if(read(kbd,&e,sizeof e)!=sizeof e)return 0;
    if(e.reset){release=held;held=0;continue;}
    if(!e.key||e.key>=sizeof keys)continue;
    unsigned bit=1u<<(e.key-1);
    if(e.down)held|=bit;else held&=~bit;
    *pressed=e.down;*key=keys[e.key];return 1;
  }
}
void DG_SetWindowTitle(const char*s){(void)s;}
int main(int argc,char**argv){char*args[32];int has=0;for(int i=1;i<argc;i++){if(!strcmp(argv[i],"-iwad"))has=1;if(!strcmp(argv[i],"-trace"))trace=1;if(!strcmp(argv[i],"-step"))singletics=true;}if(!has&&argc<30){for(int i=0;i<argc;i++)args[i]=argv[i];args[argc++]="-iwad";args[argc++]="/share/doom/doom1.wad";args[argc]=0;argv=args;}doomgeneric_Create(argc,argv);for(;;)doomgeneric_Tick();}
