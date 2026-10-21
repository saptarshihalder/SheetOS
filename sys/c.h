#ifndef SHEET_C_H
#define SHEET_C_H
#include <stddef.h>
#include <stdint.h>
#include <stdarg.h>
#include <stdbool.h>
#include <limits.h>
typedef long ssize_t;
typedef long off_t;
typedef unsigned mode_t;
typedef struct FILE { int fd, err, eof; } FILE;
struct stat { int dev; unsigned ino; short type,nlink; uint64_t size; unsigned st_mode; long st_size; };
struct timeval { long tv_sec,tv_usec; };
extern FILE *stdin,*stdout,*stderr;
extern int errno;
#define EOF (-1)
#define SEEK_SET 0
#define SEEK_CUR 1
#define SEEK_END 2
#define O_RDONLY 0
#define O_WRONLY 1
#define O_RDWR 2
#define O_CREAT 0x200
#define O_TRUNC 0x400
#define F_OK 0
#define R_OK 4
#define W_OK 2
#define S_IFDIR 0x4000
#define S_IFREG 0x8000
#define S_ISDIR(x) (((x)&0xf000)==S_IFDIR)
#define EINVAL 22
#define ENOENT 2
#define EISDIR 21
#define EACCES 13
#define ERANGE 34
#define EXIT_SUCCESS 0
#define EXIT_FAILURE 1
#define PATH_MAX 128
#define PRId64 "ld"
#define PRIu64 "lu"
#define PRIx64 "lx"
#define assert(x) ((x)?(void)0:sheet_assert(#x,__FILE__,__LINE__))
void sheet_assert(const char*,const char*,int);
int open(const char*,int,...),close(int),unlink(const char*),access(const char*,int),mkdir(const char*,mode_t),stat(const char*,struct stat*),rename(const char*,const char*);
ssize_t read(int,void*,size_t),write(int,const void*,size_t);
off_t lseek(int,off_t,int);
int gettimeofday(struct timeval*,void*),usleep(unsigned),isatty(int),system(const char*);
void exit(int) __attribute__((noreturn));
void abort(void) __attribute__((noreturn));
int atexit(void(*)(void));
char *getenv(const char*);
void *malloc(size_t),*calloc(size_t,size_t),*realloc(void*,size_t);
void free(void*);
void *memcpy(void*,const void*,size_t),*memmove(void*,const void*,size_t),*memset(void*,int,size_t);
int memcmp(const void*,const void*,size_t);
size_t strlen(const char*),strnlen(const char*,size_t);
char *strcpy(char*,const char*),*strncpy(char*,const char*,size_t),*strcat(char*,const char*),*strncat(char*,const char*,size_t),*strdup(const char*),*strchr(const char*,int),*strrchr(const char*,int),*strstr(const char*,const char*),*strerror(int);
int strcmp(const char*,const char*),strncmp(const char*,const char*,size_t),strcasecmp(const char*,const char*),strncasecmp(const char*,const char*,size_t);
int isspace(int),isdigit(int),isalpha(int),isalnum(int),isprint(int),isupper(int),islower(int),toupper(int),tolower(int),isxdigit(int);
int atoi(const char*),abs(int),rand(void);
void srand(unsigned);
long strtol(const char*,char**,int);
unsigned long strtoul(const char*,char**,int);
double atof(const char*);
FILE *fopen(const char*,const char*);
int fclose(FILE*),fflush(FILE*),fseek(FILE*,long,int),feof(FILE*),ferror(FILE*),fgetc(FILE*),getc(FILE*),fputc(int,FILE*),putc(int,FILE*),putchar(int),puts(const char*),fputs(const char*,FILE*),remove(const char*),fileno(FILE*);
long ftell(FILE*);
void rewind(FILE*),clearerr(FILE*),perror(const char*);
size_t fread(void*,size_t,size_t,FILE*),fwrite(const void*,size_t,size_t,FILE*);
char *fgets(char*,int,FILE*);
int printf(const char*,...),fprintf(FILE*,const char*,...),sprintf(char*,const char*,...),snprintf(char*,size_t,const char*,...),vsnprintf(char*,size_t,const char*,va_list),vfprintf(FILE*,const char*,va_list),sscanf(const char*,const char*,...);
void qsort(void*,size_t,size_t,int(*)(const void*,const void*));
double fabs(double);
#endif
