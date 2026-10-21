#include "c.h"

static unsigned checks;
static void test(int ok,const char *s){if(!ok){fprintf(stderr,"ctest: FAIL %s\n",s);exit(1);}checks++;}
static void fmt(const char *want,const char *f,...){char b[128];va_list a;va_start(a,f);int n=vsnprintf(b,sizeof b,f,a);va_end(a);if(n!=(int)strlen(want)||strcmp(b,want)){fprintf(stderr,"ctest: FAIL format %s: got [%s], want [%s]\n",f,b,want);exit(1);}checks++;}

int main(void){
  fmt("STCFN033","STCFN%.3d",33);
  fmt("CWILV01","CWILV%2.2d",1);
  fmt("WIA00201","WIA%d%.2d%.2d",0,2,1);
  fmt("-0042","%05d",-42);
  fmt("+00042","%+06d",42);
  fmt("-042","%.3d",-42);
  fmt("    -042","%08.3d",-42);
  fmt("  042","%05.3d",42);
  fmt("","%.0d",0);
  fmt("     ","%5.0d",0);
  fmt("0","%.*d",-1,0);
  fmt("42    ","%*d",-6,42);
  fmt("42    ","%-06d",42);
  fmt("0x0000ab","%#08x",0xab);
  fmt("0","%#.0o",0);
  fmt("00017","%.5o",15);
  fmt("18446744073709551615","%llu",18446744073709551615ULL);
  fmt("-9223372036854775808","%lld",(-9223372036854775807LL-1));
  fmt("255 -128","%hhu %hhd",255,(signed char)-128);
  char small[4];test(snprintf(small,sizeof small,"STCFN%.3d",33)==8&&!strcmp(small,"STC"),"bounded format");
  test(snprintf(0,0,"STCFN%.3d",33)==8,"format length");
  for(size_t n=1;n<100;n+=7){void *p=malloc(n);test(p&&!(15&(uintptr_t)p),"malloc alignment");memset(p,0xa5,n);free(p);}
  unsigned char *p=calloc(23,7);test(p&&!(15&(uintptr_t)p),"calloc alignment");for(unsigned j=0;j<161;j++)test(p[j]==0,"calloc zero");
  for(unsigned j=0;j<161;j++)p[j]=j;
  unsigned char *q=realloc(p,513);test(q&&!(15&(uintptr_t)q),"realloc alignment");for(unsigned j=0;j<161;j++)test(q[j]==(unsigned char)j,"realloc contents");
  p=realloc(q,32);test(p==q,"realloc shrink");free(p);test(!calloc(SIZE_MAX,2),"calloc overflow");test(!malloc(SIZE_MAX),"malloc overflow");
  FILE *f=fopen("/tmp/ctest","w+b");test(f!=0,"open tmp");
  const char data[]="0123456789abcdef";char b[24]={0};
  test(fwrite(data,4,4,f)==4,"fwrite records");test(ftell(f)==16,"ftell write");test(fseek(f,-6,SEEK_END)==0,"seek end");test(fread(b,2,3,f)==3&&!memcmp(b,"abcdef",6),"fread records");
  test(fgetc(f)==EOF&&feof(f)&&!ferror(f),"EOF");test(fseek(f,2,SEEK_SET)==0&&!feof(f),"seek clears EOF");test(fputc('Z',f)=='Z',"overwrite");test(fseek(f,-1,SEEK_CUR)==0&&fgetc(f)=='Z',"seek current");
  rewind(f);memset(b,0,sizeof b);test(fread(b,1,16,f)==16&&!strcmp(b,"01Z3456789abcdef"),"rewind/read");test(fclose(f)==0,"close");
  f=fopen("/tmp/ctest","rb");test(f!=0,"reopen");memset(b,0,sizeof b);test(fread(b,1,16,f)==16&&!strcmp(b,"01Z3456789abcdef"),"persisted file");test(fclose(f)==0&&remove("/tmp/ctest")==0,"cleanup");
  printf("ctest: PASS %u checks (format, heap, stdio)\n",checks);exit(0);
}
