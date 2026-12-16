#include "kernel/types.h"
#include "kernel/fs.h"
#include "user/user.h"

int main(void)
{
  printf("SheetOS / xv6 on RISC-V\n");
  printf("cd DIR   change directory     ps       show processes and CPU ticks\n");
  printf("ls /bin  list executables      check    run kernel tests\n");
  printf("Try echo hello > /tmp/msg   then   cat /tmp/msg | wc\n");
  printf("Shell operators   <   >   >>   |   ;   &   ( )\n");
  printf("doom -warp 1 1 -nosound   start E1M1 with a connected display\n");
  printf("W/S move, A/D turn, F fire, E use, Enter select, Esc menu, Y/N confirm\n");
  printf("/bin  ");
  int fd = open("/bin", 0);
  if (fd < 0) exit(1);
  struct dirent d;
  char name[DIRSIZ+1];
  name[DIRSIZ] = 0;
  while (read(fd, &d, sizeof d) == sizeof d)
    if (d.inum && d.name[0] != '.') {
      memmove(name, d.name, DIRSIZ);
      printf("%s ", name);
    }
  close(fd);
  printf("\n");
  exit(0);
}
