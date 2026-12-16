#include "kernel/types.h"
#include "kernel/param.h"
#include "user/user.h"

int main(void)
{
  struct task t[NPROC];
  char *s[] = {"unused","new","sleep","ready","running","zombie"};
  int n = tasks(t);
  if (n < 0) exit(1);
  printf("PID\tSTATE\tTICKS\tKiB\tCOMMAND\n");
  for (int i = 0; i < n; i++)
    printf("%d\t%s\t%lu\t%lu\t%s\n", t[i].pid, s[t[i].state],
           t[i].ticks, t[i].bytes / 1024, t[i].name);
  exit(0);
}
