#ifndef SHEET_DISPLAY_H
#define SHEET_DISPLAY_H

// A write to /dev/fb0 is either a complete RGBA frame (v1) or this
// self-contained indexed packet (v2). No pointers cross the boundary.
#define SHEET_PIXELS (320 * 200)
struct indexed_frame {
  unsigned char pixels[SHEET_PIXELS];
  unsigned char palette[256][4]; // RGBA, after guest gamma correction
};

#endif
