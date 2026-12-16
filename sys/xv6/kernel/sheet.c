#include "types.h"
#include "param.h"
#include "riscv.h"
#include "spinlock.h"
#include "sleeplock.h"
#include "fs.h"
#include "file.h"
#include "proc.h"
#include "defs.h"

#include "../../display.h"
#define FB (SHEET_PIXELS * 4)
struct sheet_event { uint seq, type, key; };
struct sheet_io {
  uint magic, version, width, height;
  volatile uint seq, ack, front, checksum;
  volatile uint inseq, inack, held, count;
  struct sheet_event events[64];
  uchar pixels[2][FB];
};
struct sheet_io sheet_io;
static struct spinlock sheetlock;
static struct sleeplock framelock;

static int
fbwrite(int user, uint64 src, int n)
{
  if (n != FB && n != sizeof(struct indexed_frame))
    return -1;
  acquiresleep(&framelock);
  acquire(&sheetlock);
  while (sheet_io.seq != sheet_io.ack) {
    if (killed(myproc())) {
      release(&sheetlock);
      releasesleep(&framelock);
      return -1;
    }
    sleep_prepare((void *)&sheet_io.seq);
    release(&sheetlock);
    sleep();
    acquire(&sheetlock);
  }
  uint back = sheet_io.front ^ 1;
  release(&sheetlock);
  if (either_copyin(sheet_io.pixels[back], user, src, n) < 0) {
    releasesleep(&framelock);
    return -1;
  }
  // Accumulate before reducing. Even for FB bytes of 0xff the larger
  // of these sums is below 2^43. Both supported lengths divide by 16.
  uint64 a = 1, b = 0;
  const uchar *pixels = sheet_io.pixels[back];
  for (int i = 0; i < n; i += 16) {
    for (int j = 0; j < 16; j++) {
      a += pixels[i+j];
      b += a;
    }
  }
  acquire(&sheetlock);
  sheet_io.version = n == FB ? 1 : 2;
  sheet_io.checksum = ((b % 65521) << 16) | (a % 65521);
  sheet_io.front = back;
  __sync_synchronize();
  sheet_io.seq++;
  release(&sheetlock);
  releasesleep(&framelock);
  return n;
}

static int
kbdread(int user, uint64 dst, int n)
{
  if (n < 8)
    return -1;
  acquire(&sheetlock);
  uint count = sheet_io.count;
  if (count > 64) {
    release(&sheetlock);
    return -1;
  }
  for (uint i = 0; i < count; i++) {
    struct sheet_event e = sheet_io.events[i];
    if (e.seq <= sheet_io.inack)
      continue;
    if (e.seq != sheet_io.inack + 1 || e.seq > sheet_io.inseq || e.type > 2 || e.key > 10) {
      release(&sheetlock);
      return -1;
    }
    struct { uint seq; ushort key; uchar down, reset; } out = {e.seq, e.key, e.type == 1, e.type == 2};
    if (either_copyout(user, dst, &out, 8) < 0) {
      release(&sheetlock);
      return -1;
    }
    sheet_io.inack = e.seq;
    release(&sheetlock);
    return 8;
  }
  release(&sheetlock);
  return 0;
}

void
sheetpoll(void)
{
  acquire(&sheetlock);
  if (sheet_io.seq == sheet_io.ack)
    wakeup(&sheet_io.seq);
  release(&sheetlock);
}

void
sheetinit(void)
{
  initlock(&sheetlock, "sheet");
  initsleeplock(&framelock, "frame");
  sheet_io.magic = 0x53484f53;
  sheet_io.version = 1;
  sheet_io.width = 320;
  sheet_io.height = 200;
  sheet_io.checksum = ((FB % 65521) << 16) | 1;
  devsw[2].write = fbwrite;
  devsw[3].read = kbdread;
}
