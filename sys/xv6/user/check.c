#include "kernel/types.h"
#include "kernel/stat.h"
#include "kernel/fcntl.h"
#include "user/user.h"
static char b[1024];
static void fail(char *s) { printf("check: %s failed\n", s); exit(1); }
int main(void)
{
  int p = fork();
  if (p < 0) fail("fork");
  if (!p) { volatile uint64 n = 0; for (;;) n++; }
  pause(3);
  if (kill(p) < 0 || wait(0) != p) fail("preemption/wait");
  printf("check: non-yielding child preempted\n");
  p = fork();
  if (p < 0) fail("protection fork");
  if (!p) { *(volatile char *)0 = 42; exit(2); }
  int status;
  if (wait(&status) != p || status != -1) fail("protection");
  int fd = open("/tmp/large", O_CREATE | O_RDWR | O_TRUNC);
  if (fd < 0) fail("open");
  for (int j = 0; j < 400; j++) {
    for (int i = 0; i < sizeof b; i++) b[i] = (j * 7 + i) & 255;
    if (write(fd, b, sizeof b) != sizeof b) fail("large write");
  }
  if (lseek(fd, 300 * 1024, 0) != 300 * 1024 || read(fd, b, sizeof b) != sizeof b) fail("seek");
  for (int i = 0; i < sizeof b; i++) if ((uchar)b[i] != ((300 * 7 + i) & 255)) fail("large read");
  if (lseek(fd, 1L << 32, 0) != -1 || lseek(fd, -(1L << 40), 1) != -1) fail("wide invalid seek");
  close(fd);
  if (unlink("/tmp/large") < 0) fail("large truncate");
  printf("check: protection, large file, seek, truncate passed\n");
  int f[2];
  if (pipe(f) < 0) fail("pipe");
  p = fork();
  if (p < 0) fail("pipe fork");
  if (!p) {
    close(f[0]);
    for (int j = 0; j < 20; j++) {
      for (int i = 0; i < sizeof b; i++) b[i] = (j + i) & 255;
      if (write(f[1], b, sizeof b) != sizeof b) fail("pipe write");
    }
    close(f[1]);
    exit(0);
  }
  close(f[1]);
  int total = 0, n;
  while ((n = read(f[0], b, sizeof b)) > 0) {
    for (int i = 0; i < n; i++) {
      int at = total + i;
      if ((uchar)b[i] != ((at / 1024 + at % 1024) & 255)) fail("pipe data");
    }
    total += n;
  }
  close(f[0]);
  if (n < 0 || total != 20480 || wait(&status) != p || status != 0) fail("pipe EOF/wait");
  printf("check: inherited descriptors, blocking pipe, EOF passed\n");
  mkdir("/tmp/d");
  if (rename("/tmp/d", "/tmp/d/x") != -1 || rename("/tmp/d/x", "/tmp/d") != -1) fail("directory rename rejection");
  fd = open("/tmp/a", O_CREATE | O_RDWR | O_TRUNC);
  if (fd < 0 || write(fd, "yes", 3) != 3) fail("rename create");
  close(fd);
  if (rename("/tmp/a", "/tmp/b") < 0 || open("/tmp/a", 0) != -1) fail("rename move");
  fd = open("/tmp/b", 0);
  if (fd < 0 || read(fd, b, 3) != 3 || memcmp(b, "yes", 3)) fail("rename contents");
  close(fd);
  unlink("/tmp/b");
  unlink("/tmp/d");
  p = fork();
  if (p < 0) fail("exec fork");
  if (!p) {
    char *args[] = {"echo", "check: ordinary ELF exec passed", 0};
    exec("/bin/echo", args);
    fail("exec");
  }
  if (wait(&status) != p || status != 0) fail("exec wait");
  printf("check: PASS\n");
  exit(0);
}
