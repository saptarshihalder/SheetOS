#include "c.h"
static long sc(long n,long a,long b,long c){register long x asm("a0")=a,y asm("a1")=b,z asm("a2")=c,k asm("a7")=n;asm volatile("ecall":"+r"(x):"r"(y),"r"(z),"r"(k):"memory");return x;}
int errno;
static FILE streams[16]={{0},{1},{2}};
FILE *stdin=&streams[0],*stdout=&streams[1],*stderr=&streams[2];
static int used[16]={1,1,1};
static void(*endfn[32])(void);static int nend;
int open(const char*p,int f,...){int r=sc(15,(long)p,f,0);if(r<0)errno=ENOENT;return r;}
int close(int f){return sc(21,f,0,0);}ssize_t read(int f,void*b,size_t n){return sc(5,f,(long)b,n);}ssize_t write(int f,const void*b,size_t n){return sc(16,f,(long)b,n);}
off_t lseek(int f,off_t p,int w){return sc(23,f,p,w);}int unlink(const char*p){return sc(18,(long)p,0,0);}int mkdir(const char*p,mode_t m){(void)m;return sc(20,(long)p,0,0);}int remove(const char*p){return unlink(p);}
int stat(const char*p,struct stat*s){int f=open(p,0);if(f<0)return -1;int r=sc(8,f,(long)s,0);close(f);if(r>=0){s->st_mode=s->type==1?S_IFDIR:S_IFREG;s->st_size=s->size;}return r;}
int access(const char*p,int m){(void)m;struct stat s;return stat(p,&s);}int rename(const char*a,const char*b){return sc(25,(long)a,(long)b,0);}int isatty(int f){return f>=0&&f<3;}int system(const char*s){(void)s;errno=EINVAL;return -1;}char *getenv(const char*s){(void)s;return 0;}
int gettimeofday(struct timeval*t,void*z){(void)z;long ms=sc(24,0,0,0);t->tv_sec=ms/1000;t->tv_usec=ms%1000*1000;return 0;}int usleep(unsigned n){return sc(13,(n+9999)/10000,0,0);}
int atexit(void(*f)(void)){if(nend==32)return -1;endfn[nend++]=f;return 0;}void exit(int n){while(nend)endfn[--nend]();sc(2,n,0,0);for(;;){}}void abort(void){exit(1);}void sheet_assert(const char*x,const char*f,int n){fprintf(stderr,"assert: %s %s:%d\n",x,f,n);abort();}
void *memset(void*d,int c,size_t n){unsigned char*p=d;while(n--)*p++=c;return d;}void *memcpy(void*d,const void*s,size_t n){unsigned char*p=d;const unsigned char*q=s;while(n--)*p++=*q++;return d;}void *memmove(void*d,const void*s,size_t n){if((uintptr_t)d<(uintptr_t)s)return memcpy(d,s,n);unsigned char*p=d;const unsigned char*q=s;while(n){n--;p[n]=q[n];}return d;}int memcmp(const void*a,const void*b,size_t n){const unsigned char*p=a,*q=b;while(n--){if(*p!=*q)return *p-*q;p++;q++;}return 0;}
size_t strlen(const char*s){size_t n=0;while(s[n])n++;return n;}size_t strnlen(const char*s,size_t m){size_t n=0;while(n<m&&s[n])n++;return n;}char *strcpy(char*d,const char*s){char*r=d;while((*d++=*s++));return r;}char *strncpy(char*d,const char*s,size_t n){char*r=d;while(n&&*s){*d++=*s++;n--;}while(n--)*d++=0;return r;}char *strcat(char*d,const char*s){strcpy(d+strlen(d),s);return d;}char *strncat(char*d,const char*s,size_t n){char*p=d+strlen(d);while(n--&&*s)*p++=*s++;*p=0;return d;}char *strdup(const char*s){char*p=malloc(strlen(s)+1);if(p)strcpy(p,s);return p;}
int strcmp(const char*a,const char*b){while(*a&&*a==*b){a++;b++;}return (unsigned char)*a-(unsigned char)*b;}int strncmp(const char*a,const char*b,size_t n){while(n--){if(*a!=*b)return (unsigned char)*a-(unsigned char)*b;if(!*a)return 0;a++;b++;}return 0;}char *strchr(const char*s,int c){do{if((unsigned char)*s==(unsigned char)c)return (char*)s;}while(*s++);return 0;}char *strrchr(const char*s,int c){char*r=0;do{if((unsigned char)*s==(unsigned char)c)r=(char*)s;}while(*s++);return r;}char *strstr(const char*s,const char*p){size_t n=strlen(p);do{if(!strncmp(s,p,n))return (char*)s;}while(*s++);return 0;}
int isspace(int c){return c==' '||(c>=9&&c<=13);}int isdigit(int c){return c>='0'&&c<='9';}int isalpha(int c){return (c>='A'&&c<='Z')||(c>='a'&&c<='z');}int isalnum(int c){return isalpha(c)||isdigit(c);}int isprint(int c){return c>=32&&c<127;}int isupper(int c){return c>='A'&&c<='Z';}int islower(int c){return c>='a'&&c<='z';}int toupper(int c){return islower(c)?c-32:c;}int tolower(int c){return isupper(c)?c+32:c;}int isxdigit(int c){return isdigit(c)||(tolower(c)>='a'&&tolower(c)<='f');}int strcasecmp(const char*a,const char*b){while(*a&&tolower(*a)==tolower(*b)){a++;b++;}return tolower(*a)-tolower(*b);}int strncasecmp(const char*a,const char*b,size_t n){while(n--){int d=tolower(*a)-tolower(*b);if(d||!*a)return d;a++;b++;}return 0;}char *strerror(int e){return e==ENOENT?"no such file":"I/O error";}
typedef struct chunk {size_t size;struct chunk *next;int free;uint64_t pad;} chunk;
static chunk *heap;
void *malloc(size_t n){if(!n)n=1;if(n>SIZE_MAX-15-sizeof(chunk))return 0;n=(n+15)&~15UL;for(chunk*p=heap;p;p=p->next)if(p->free&&p->size>=n){p->free=0;return p+1;}size_t total=n+sizeof(chunk);if(total>0x7fffffff)return 0;chunk*p=(void*)sc(12,total,1,0);if(p==(void*)-1)return 0;p->size=n;p->next=heap;p->free=0;heap=p;return p+1;}void free(void*p){if(p)((chunk*)p-1)->free=1;}void *calloc(size_t n,size_t s){if(s&&n>SIZE_MAX/s)return 0;void*p=malloc(n*s);if(p)memset(p,0,n*s);return p;}void *realloc(void*p,size_t n){if(!p)return malloc(n);if(!n){free(p);return 0;}chunk*h=(chunk*)p-1;if(n<=h->size)return p;void*q=malloc(n);if(q){memcpy(q,p,h->size);free(p);}return q;}
unsigned long strtoul(const char*s,char**end,int base){while(isspace(*s))s++;int neg=*s=='-';if(*s=='-'||*s=='+')s++;if((base==0||base==16)&&s[0]=='0'&&(s[1]=='x'||s[1]=='X')){base=16;s+=2;}if(!base)base=*s=='0'?8:10;unsigned long v=0;const char*start=s;for(;;){int c=tolower(*s),d=isdigit(c)?c-'0':c>='a'&&c<='z'?c-'a'+10:99;if(d>=base)break;v=v*base+d;s++;}if(end)*end=(char*)(s==start?start:s);return neg?0-v:v;}long strtol(const char*s,char**e,int b){return (long)strtoul(s,e,b);}int atoi(const char*s){return strtol(s,0,10);}int abs(int n){return n<0?-n:n;}double atof(const char*s){while(isspace(*s))s++;int neg=*s=='-';if(*s=='-'||*s=='+')s++;double v=0,d=1;while(isdigit(*s))v=v*10+*s++-'0';if(*s=='.'){s++;while(isdigit(*s)){d*=10;v+=(*s++-'0')/d;}}return neg?-v:v;}double fabs(double x){return x<0?-x:x;}static unsigned rnd=1;void srand(unsigned s){rnd=s;}int rand(void){rnd=rnd*1103515245+12345;return (rnd>>1)&0x7fffffff;}
FILE *fopen(const char*p,const char*m){int f=m[0]=='r'?0:m[0]=='w'?O_CREAT|O_WRONLY|O_TRUNC:O_CREAT|O_WRONLY;if(strchr(m,'+'))f=(f&~3)|O_RDWR;int fd=open(p,f);if(fd<0)return 0;if(m[0]=='a')lseek(fd,0,SEEK_END);for(int i=3;i<16;i++)if(!used[i]){used[i]=1;streams[i]=(FILE){fd,0,0};return &streams[i];}close(fd);return 0;}int fclose(FILE*f){int r=close(f->fd);for(int i=3;i<16;i++)if(f==&streams[i])used[i]=0;return r;}int fflush(FILE*f){(void)f;return 0;}int fseek(FILE*f,long o,int w){long r=lseek(f->fd,o,w);if(r<0){f->err=1;return -1;}f->eof=0;return 0;}long ftell(FILE*f){return lseek(f->fd,0,SEEK_CUR);}void rewind(FILE*f){fseek(f,0,SEEK_SET);}int feof(FILE*f){return f->eof;}int ferror(FILE*f){return f->err;}void clearerr(FILE*f){f->eof=f->err=0;}int fileno(FILE*f){return f->fd;}
size_t fread(void*b,size_t s,size_t n,FILE*f){if(!s||!n)return 0;if(n>SIZE_MAX/s){f->err=1;return 0;}size_t len=s*n,done=0;while(done<len){long r=read(f->fd,(char*)b+done,len-done);if(r<=0){if(r<0)f->err=1;else f->eof=1;break;}done+=r;}return done/s;}size_t fwrite(const void*b,size_t s,size_t n,FILE*f){if(!s||!n)return 0;if(n>SIZE_MAX/s){f->err=1;return 0;}size_t len=s*n,done=0;while(done<len){long r=write(f->fd,(const char*)b+done,len-done);if(r<=0){f->err=1;break;}done+=r;}return done/s;}int fgetc(FILE*f){unsigned char c;return fread(&c,1,1,f)==1?c:EOF;}int getc(FILE*f){return fgetc(f);}int fputc(int c,FILE*f){unsigned char b=c;return fwrite(&b,1,1,f)==1?b:EOF;}int putc(int c,FILE*f){return fputc(c,f);}int putchar(int c){return fputc(c,stdout);}int fputs(const char*s,FILE*f){return fwrite(s,1,strlen(s),f)==strlen(s)?0:EOF;}int puts(const char*s){return fputs(s,stdout)<0?EOF:fputc('\n',stdout);}char *fgets(char*b,int n,FILE*f){if(n<=0)return 0;int i=0,c;while(i<n-1&&(c=fgetc(f))!=EOF){b[i++]=c;if(c=='\n')break;}b[i]=0;return i?b:0;}void perror(const char*s){fprintf(stderr,"%s: %s\n",s,strerror(errno));}
static void emit(char*b,size_t n,size_t*at,char c){if(*at+1<n)b[*at]=c;(*at)++;}
int vsnprintf(char*b,size_t n,const char*f,va_list ap){
  size_t at=0;
  while(*f){
    if(*f!='%'){emit(b,n,&at,*f++);continue;}
    f++;if(*f=='%'){emit(b,n,&at,*f++);continue;}
    int left=0,zero=0,plus=0,space=0,alt=0;
    while(*f=='-'||*f=='0'||*f=='+'||*f==' '||*f=='#'){if(*f=='-')left=1;if(*f=='0')zero=1;if(*f=='+')plus=1;if(*f==' ')space=1;if(*f=='#')alt=1;f++;}
    int width=0;
    if(*f=='*'){width=va_arg(ap,int);f++;if(width<0){if(width==INT_MIN){errno=ERANGE;return -1;}left=1;width=-width;}}
    else while(isdigit(*f)){int d=*f++-'0';if(width>(INT_MAX-d)/10){errno=ERANGE;return -1;}width=width*10+d;}
    int prec=-1;
    if(*f=='.'){f++;prec=0;if(*f=='*'){prec=va_arg(ap,int);f++;if(prec<0)prec=-1;}else while(isdigit(*f)){int d=*f++-'0';if(prec>(INT_MAX-d)/10){errno=ERANGE;return -1;}prec=prec*10+d;}}
    int lng=0;
    if(*f=='h'){f++;lng=1;if(*f=='h'){f++;lng=2;}}
    else if(*f=='l'){f++;lng=3;if(*f=='l'){f++;lng=4;}}
    else if(*f=='z'){f++;lng=5;}else if(*f=='t'){f++;lng=6;}else if(*f=='j'){f++;lng=7;}
    char c=*f?*f++:0,tmp[96];const char*s=tmp;int len=0;
    if(c=='d'||c=='i'||c=='u'||c=='x'||c=='X'||c=='o'||c=='p'){
      uint64_t v;int neg=0,base=c=='x'||c=='X'||c=='p'?16:c=='o'?8:10;char pre[3];int pn=0;
      if(c=='p')v=(uintptr_t)va_arg(ap,void*);
      else if(c=='d'||c=='i'){
        int64_t q=lng==4?va_arg(ap,long long):lng==3?va_arg(ap,long):lng==5?va_arg(ap,ssize_t):lng==6?va_arg(ap,ptrdiff_t):lng==7?va_arg(ap,intmax_t):va_arg(ap,int);
        if(lng==1)q=(short)q;else if(lng==2)q=(signed char)q;
        neg=q<0;v=neg?0ULL-(uint64_t)q:(uint64_t)q;
        if(neg)pre[pn++]='-';else if(plus)pre[pn++]='+';else if(space)pre[pn++]=' ';
      }else{
        v=lng==4?va_arg(ap,unsigned long long):lng==3?va_arg(ap,unsigned long):lng==5?va_arg(ap,size_t):lng==6?va_arg(ap,uintptr_t):lng==7?va_arg(ap,uintmax_t):va_arg(ap,unsigned);
        if(lng==1)v=(unsigned short)v;else if(lng==2)v=(unsigned char)v;
      }
      if(c=='p'||(alt&&base==16&&v)){pre[pn++]='0';pre[pn++]=c=='X'?'X':'x';}
      char rev[64];int digits=0;
      if(v||prec!=0)do{unsigned d=v%base;rev[digits++]=d<10?'0'+d:(c=='X'?'A':'a')+d-10;v/=base;}while(v);
      int zeros=prec>digits?prec-digits:0;
      if(alt&&base==8&&!zeros&&(!digits||rev[digits-1]!='0'))zeros=1;
      long total=(long)pn+zeros+digits;int pad=width>total?width-total:0;
      if(!left&&(!zero||prec>=0))while(pad-->0)emit(b,n,&at,' ');
      for(int j=0;j<pn;j++)emit(b,n,&at,pre[j]);
      if(!left&&zero&&prec<0)while(pad-->0)emit(b,n,&at,'0');
      while(zeros-->0)emit(b,n,&at,'0');
      while(digits)emit(b,n,&at,rev[--digits]);
      if(left)while(pad-->0)emit(b,n,&at,' ');
      continue;
    }
    if(c=='s'){s=va_arg(ap,char*);if(!s)s="(null)";len=prec>=0?strnlen(s,prec):strlen(s);zero=0;}
    else if(c=='c'){tmp[0]=va_arg(ap,int);len=1;zero=0;}
    else if(c=='f'||c=='g'){double v=va_arg(ap,double);if(v<0){tmp[len++]='-';v=-v;}else if(plus)tmp[len++]='+';else if(space)tmp[len++]=' ';unsigned long a=(unsigned long)v;char rev[32];int k=0;do{rev[k++]='0'+a%10;a/=10;}while(a);while(k)tmp[len++]=rev[--k];if(prec<0)prec=6;if(prec>12)prec=12;if(prec){tmp[len++]='.';v-=(unsigned long)v;while(prec--){v*=10;int d=(int)v;tmp[len++]='0'+d;v-=d;}}}
    else{tmp[len++]=c?c:'?';zero=0;}
    int start=0;
    if(!left&&zero&&len&&(s[0]=='-'||s[0]=='+'||s[0]==' ')){emit(b,n,&at,s[0]);start=1;}
    if(!left)for(int j=len;j<width;j++)emit(b,n,&at,zero?'0':' ');
    for(int j=start;j<len;j++)emit(b,n,&at,s[j]);
    if(left)for(int j=len;j<width;j++)emit(b,n,&at,' ');
  }
  if(n)b[at<n?at:n-1]=0;
  if(at>INT_MAX){errno=ERANGE;return -1;}return at;
}
int snprintf(char*b,size_t n,const char*f,...){va_list a;va_start(a,f);int r=vsnprintf(b,n,f,a);va_end(a);return r;}int sprintf(char*b,const char*f,...){va_list a;va_start(a,f);int r=vsnprintf(b,SIZE_MAX,f,a);va_end(a);return r;}int vfprintf(FILE*f,const char*s,va_list ap){char b[2048];int n=vsnprintf(b,sizeof b,s,ap);int len=n<(int)sizeof b?n:(int)sizeof b-1;return fwrite(b,1,len,f)==(size_t)len?n:-1;}int fprintf(FILE*f,const char*s,...){va_list a;va_start(a,s);int r=vfprintf(f,s,a);va_end(a);return r;}int printf(const char*s,...){va_list a;va_start(a,s);int r=vfprintf(stdout,s,a);va_end(a);return r;}
int sscanf(const char*s,const char*f,...){va_list a;va_start(a,f);int n=0;while(*f){if(isspace(*f)){while(isspace(*s))s++;f++;continue;}if(*f!='%'){if(*s++!=*f++)break;continue;}f++;int width=0;while(isdigit(*f))width=width*10+*f++-'0';int lng=0;if(*f=='l'){lng=1;f++;}char c=*f++;while(isspace(*s))s++;if(c=='s'){char*p=va_arg(a,char*);int j=0;while(*s&&!isspace(*s)&&(!width||j<width)){*p++=*s++;j++;}if(!j)break;*p=0;}else if(c=='d'||c=='i'||c=='u'||c=='x'){char*e;long v=strtol(s,&e,c=='x'?16:c=='i'?0:10);if(e==s)break;s=e;if(lng)*va_arg(a,long*)=v;else *va_arg(a,int*)=v;}else if(c=='f'||c=='g'){if(!isdigit(*s)&&*s!='-'&&*s!='+')break;double v=atof(s);while(*s&&(isdigit(*s)||*s=='.'||*s=='-'||*s=='+'))s++;if(lng)*va_arg(a,double*)=v;else *va_arg(a,float*)=v;}else break;n++;}va_end(a);return n;}
void qsort(void*p,size_t n,size_t s,int(*cmp)(const void*,const void*)){unsigned char*b=p;for(size_t i=1;i<n;i++)for(size_t j=i;j&&cmp(b+(j-1)*s,b+j*s)>0;j--)for(size_t k=0;k<s;k++){unsigned char t=b[(j-1)*s+k];b[(j-1)*s+k]=b[j*s+k];b[j*s+k]=t;}}
