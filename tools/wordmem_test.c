#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "../sys/wordmem.h"

int main(void)
{
  unsigned char seed[4352], expected[4352], actual[4352];
  for (unsigned i = 0; i < sizeof seed; i++)
    seed[i] = i * 113 + i / 31;

  // Compare the entire object including canaries, for both directions of
  // overlap, unequal alignments, unrolled loop tails and page-sized copies.
  for (unsigned n = 0; n <= 160; n++) {
    for (unsigned dst = 0; dst < 32; dst++) {
      for (unsigned src = 0; src < 32; src++) {
        memcpy(expected, seed, sizeof seed);
        memcpy(actual, seed, sizeof seed);
        memmove(expected + dst, expected + src, n);
        assert(word_move(actual + dst, actual + src, n) == actual + dst);
        assert(memcmp(actual, expected, sizeof actual) == 0);
      }
      int value = (int)n * 37 - 100;
      memset(expected + dst, value, n);
      assert(word_fill(actual + dst, value, n) == actual + dst);
      assert(memcmp(actual, expected, sizeof actual) == 0);
    }
  }
  for (unsigned i = 0; i < 16; i++) {
    memmove(expected + i, expected + 32, 4096);
    word_move(actual + i, actual + 32, 4096);
    assert(memcmp(actual, expected, sizeof actual) == 0);
    memset(expected + i, 0, 4096);
    word_fill(actual + i, 0, 4096);
    assert(memcmp(actual, expected, sizeof actual) == 0);
  }
  puts("ok word_move and word_fill");
}
