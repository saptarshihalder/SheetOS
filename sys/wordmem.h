// Shared by the freestanding kernel and libc. A word access must be aligned
// even on a CPU which happens to support misaligned loads. may_alias makes it
// legal to copy arbitrary object representations through this type.
#ifndef SHEET_WORDMEM_H
#define SHEET_WORDMEM_H
typedef __UINTPTR_TYPE__ memword __attribute__((__may_alias__));

static inline void *
word_fill(void *dst, int value, __SIZE_TYPE__ n)
{
  unsigned char *d = dst;
  const unsigned char byte = value;
  const memword pattern = (~(memword)0 / 255) * byte;
  const unsigned w = sizeof(memword);

  while (n && (memword)d % w) {
    *d++ = byte;
    n--;
  }
  while (n >= 8 * w) {
    memword *p = (memword *)d;
    for (unsigned i = 0; i < 8; i++)
      p[i] = pattern;
    d += 8 * w;
    n -= 8 * w;
  }
  while (n >= w) {
    *(memword *)d = pattern;
    d += w;
    n -= w;
  }
  while (n--)
    *d++ = byte;
  return dst;
}

static inline void *
word_move(void *dst, const void *src, __SIZE_TYPE__ n)
{
  unsigned char *d = dst;
  const unsigned char *s = src;
  const unsigned w = sizeof(memword);

  if (!n || d == s)
    return dst;
  // Only a destination inside the source must be copied backwards.
  if ((memword)d - (memword)s < n) {
    if (((memword)d ^ (memword)s) % w == 0) {
      while (n && (memword)(d + n) % w) {
        n--;
        d[n] = s[n];
      }
      while (n >= w) {
        n -= w;
        *(memword *)(d + n) = *(const memword *)(s + n);
      }
    }
    while (n) {
      n--;
      d[n] = s[n];
    }
    return dst;
  }
  if (((memword)d ^ (memword)s) % w == 0) {
    while (n && (memword)d % w) {
      *d++ = *s++;
      n--;
    }
    while (n >= 8 * w) {
      for (unsigned i = 0; i < 8; i++)
        ((memword *)d)[i] = ((const memword *)s)[i];
      d += 8 * w;
      s += 8 * w;
      n -= 8 * w;
    }
    while (n >= w) {
      *(memword *)d = *(const memword *)s;
      d += w;
      s += w;
      n -= w;
    }
  }
  while (n--)
    *d++ = *s++;
  return dst;
}
#endif
