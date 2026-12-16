// Physical memory allocator, for user processes,
// kernel stacks, page-table pages,
// and pipe buffers. Allocates whole 4096-byte pages.

#include "types.h"
#include "param.h"
#include "memlayout.h"
#include "spinlock.h"
#include "riscv.h"
#include "defs.h"

extern char end[]; // first address after kernel.
                   // defined by kernel.ld.

struct run {
  struct run *next;
};

struct {
  struct spinlock lock;
  struct run *freelist;
  uint64 next;
} kmem;

void
kinit()
{
  initlock(&kmem.lock, "kmem");
  kmem.next = PGROUNDUP((uint64)end);
}

// Free the page of physical memory pointed at by pa,
// which normally should have been returned by a
// call to kalloc().
void
kfree(void *pa)
{
  struct run *r;

  if (((uint64)pa % PGSIZE) != 0 || (char *)pa < end || (uint64)pa >= PHYSTOP)
    panic("kfree");


  r = (struct run *)pa;

  acquire(&kmem.lock);
  if ((uint64)pa >= kmem.next)
    panic("kfree unused");
  r->next = kmem.freelist;
  kmem.freelist = r;
  release(&kmem.lock);
}

// Allocate one 4096-byte page of physical memory.
// Returns a pointer that the kernel can use.
// Returns 0 if the memory cannot be allocated.
void *
kalloc(void)
{
  struct run *r;

  acquire(&kmem.lock);
  r = kmem.freelist;
  if (r)
    kmem.freelist = r->next;
  else if (kmem.next < PHYSTOP) {
    r = (struct run *)kmem.next;
    kmem.next += PGSIZE;
  }
  release(&kmem.lock);

  return (void *)r;
}
