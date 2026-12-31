# SheetOS Live

[Download the system workbook](../SheetOS-Live.xlsx) · [Inspect the CPU](cpu.mjs) · [Run the tests](test.mjs)

The live machine fetches RV64 instructions from its current memory. A user program can occupy RAM that held something else a moment earlier. That lets xv6 load an executable with the same disk driver and page-table code it uses on the reference machine.

The checked-in workbook contains the xv6 kernel, a fresh filesystem and 21 programs. It excludes game data. The private build includes the existing DOOM port and uses a local copy of the guest disk with music removed. Every new workbook starts at the kernel entry point, with empty registers, a zero cycle count and the disk's power-on contents. There is no saved emulator session, screen recording, add-in, macro or external data connection.

**Verification boundary.** A host evaluator runs the generated formulas for long tests. A second engine tests formulas read back from the saved file. Neither test measures Microsoft Excel. Desktop calculation order, throughput and save/reopen behavior still need an Excel run. Treat this as an experimental workbook and keep a clean copy.

## First five minutes in desktop Excel

1. Close other workbooks. Open the download in an up-to-date Microsoft 365 desktop with `LAMBDA`, `LET`, `REDUCE` and `SEQUENCE`. Record the previous settings. Use manual calculation, enable iteration and start with 32 maximum iterations and a maximum change of 0.001. Excel can share these settings across open books.
2. On **Control**, leave the clock at RESET and press F9. Wait for calculation to finish. Set the stop cycle to **128**, select RUN and press F9. Repeat F9 if pages are still committing. Compare the table below.
3. Switch to HOLD and press F9. Wait for **Engine B6** to show TRUE. Save a copy, close it and reopen it. Compare the cycles, PC and CPU checksum again. The [saved-copy verifier](#audit-a-saved-copy) also checks every page change. Stop here if the state changes. Never reset a copy you want to preserve.
4. Set the stop cycle to **2,000,000**, select RUN and press F9. Each calculation can run multiple batches. Start small and time one calculation before raising the batch size or iteration count. Guide has a timing table. A long calculation can make Excel unresponsive.
5. On the system disk, leave `ls` in B13 at the shell prompt, set Send ID to 1 and raise the limit to 6,000,000. Use F9 until the next prompt. For `check`, set the command, raise Send ID to 2 and increase the limit to 90,000,000. The large-file test takes many more cycles. The protection test intentionally faults one child.
6. Use HOLD before saving. To start from scratch, clear Send ID, Ack frame and Key to zero, select RESET and recalculate. RESET also discards disk changes. Restore the previous Excel settings when finished.

| Cycle | Next PC | CPU Adler-32 | Expected observation |
| ---: | --- | --- | --- |
| 128 | `00800082BC` | `380417E3` | 128 retired instructions |
| 256 | `00800033A8` | `813617C6` | Stack-page updates have crossed a batch boundary |
| 1,765,742 | `0080001084` | `497A30DF` | System disk reaches the first prompt |
| 1,785,024 | `0080001084` | `58DE2FFB` | Full disk reaches the first prompt |

The first two checks use the pinned kernel. The two prompts are separate cold boots. Different disk contents can change the amount of work done at startup. The CPU checksum covers PC, cycles, retirements, privilege, idle flag, integer registers and the stored CSRs. It excludes RAM and peripherals. Compare machines with the same input history. A matching checksum alone cannot establish that all memory matches.

## Package an existing guest

From the root, use Node 22 or later, Python 3.10 or later and the repository's [pinned Zig toolchain](../../README.md#build-the-guest). If the guest build already exists, skip the compiler steps. In a virtual environment use the Python executable that has XlsxWriter installed. The builder also accepts `PYTHON` in the environment.

```sh
python3 -m pip install XlsxWriter==3.2.9
node build.mjs doom
node build.mjs build
node excel/live/build.mjs
node excel/live/build.mjs --private
```

The default output is `outputs/excel/SheetOS-Live.xlsx`. The private build writes `outputs/private/SheetOS-Live.xlsx`. It zeroes all 13 music entries in an in-memory copy of the local shareware IWAD, keeping file offsets and block numbers unchanged. The original WAD and reference disk stay intact. Keep the private copy local. Only the system workbook is checked in. Close the build tools before using either file.

On the private disk, wait for the **first** prompt from a cold boot. Leave `doom -warp 1 1 -nosound -step` in B13. Change Send ID from 0 to 1 and set the cycle limit to 52,000,000. Press F9 as needed. The game opens its data through xv6. Each published frame stops the clock. Inspect Screen before setting Ack frame to the displayed frame number. The next calculation deposits the acknowledgement and any key event in the guest mailbox.

The host evaluator produced these results from the saved private workbook with no keys. The frame hashes match the [QEMU records](../measurements.json).

| Frame | Cycle | Packet Adler-32 | Expanded RGBA SHA-256 |
| ---: | ---: | --- | --- |
| 1 | 47,735,500 | `F6898FE3` | `b0b061664cd7fe320d0e014c4a3efe4906a48a8dccc78262ca325e2e8323bb55` |
| 2 | 49,356,694 | `42A7904C` | `68d126bc44daf1be1f6eb1fe07194838cd87081f2e6dc75905aab773445b2270` |

| Key | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Action | Up | Down | Left | Right | Fire | Use | Enter | Escape | Y | N |

Enter a positive code to press a key, its negative to release it, or zero to send no event. Wait for Engine B15 and B16 to agree before sending another key. An unread event stays in the mailbox. The display reads all 320 × 200 indices and the current RGBA palette from the published bank. It rounds RGB channels to six levels for Excel's 216 conditional formatting rules. The frame tests below use all original color bits.

## Audit a saved copy

Switch to HOLD, recalculate, wait for Engine B6 to show TRUE, then save a copy. Close it before running the checker. The checker uses Python's standard library and reads the existing cached cell values. It has no calculation engine or write operation.

```sh
python3 excel/live/audit.py held.xlsx --check-boot
python3 excel/live/audit.py held.xlsx --compare reopened.xlsx
python3 excel/live/audit.py frame.xlsx --check-frame
python3 excel/live/audit.py turn.xlsx --check-keys
```

- With 128 cycles per batch, stop at 128 or 256 cycles after RESET. `--check-boot` checks the entire CPU state, device state, write log and every page differing from its power-on contents against [the early boot hashes](boot.json).
- Reopen `held.xlsx` in Excel, keep HOLD selected, recalculate and save as `reopened.xlsx`. The comparison covers the CPU log, devices, RAM and disk, including page generations. It should fail if a single cached page changes.
- At Frame ready, select HOLD before acknowledging the frame. `--check-frame` verifies the indexed checksum and expanded colors against the input-free QEMU run. For the [keyboard sequence](keyboard.json), use `--check-keys` to compare the pixels and the guest's key acknowledgement. The two runs diverge at frame 3.

Omit the flags to inspect a different point in the run. Cached values establish consistency only. Record the Excel version, settings, time and uncut run separately to establish what calculated them.

## What one calculation does

- **Engine B2** holds the scalar machine state. A batch uses `REDUCE` to advance up to the selected number of steps. The cycle limit, prompt flag, frame counter and a write-log limit can stop it early. Engine B4 keeps iteration numeric. The clock never uses wall time as a guest input.
- **Banks** has 32,768 RAM pages and 16,384 disk pages. A page holds 4,096 bytes as hexadecimal 64-bit words, plus an eight-digit generation. An untouched zero page needs just the generation. A complete register never passes through a floating-point number.
- **Stores** prepend the aligned physical address and the full merged word to a log. Loads check that log first. A page replays matching writes oldest first, then tags itself with the resulting cycle. The CPU waits for every affected page to carry the right tag. Repeating a page calculation is safe. A one-bit hint per MiB narrows the work each iteration. A stale hint can delay a commit but cannot acknowledge it.
- **Page fills** are optional. Guide B40 controls a specialization of the compiler's eleven-instruction loop. The fast path checks the actual instruction bytes, register values, translation paths, interrupt deadline and remaining cycle budget. It advances all 704 instructions of a 4 KiB fill at once, records one repeated word and ends the batch. A changed instruction, an imminent timer or a partial fill falls back to ordinary execution.
- **Devices** implement the UART, supervisor interrupt controller, timer, xv6's three-descriptor virtio requests, frame acknowledgements and key events. The disk controller follows descriptors in guest RAM and can read and write the filesystem.
- **Limits** include one hart, an absolute stop cycle up to 4,000,000, a rolling 1,024-byte UART window and a 96-character ASCII command field. Automatic prompt detection watches for the UART bytes `$ ` and can also stop on that sequence in program output. This machine targets the included xv6 build and its low Sv39 address range. It has no general hardware compliance claim, compressed instructions, floating-point ISA, audio output or real-time guarantee.

## Reproduce the checks

```sh
node excel/live/build.mjs
node excel/live/test.mjs outputs/excel/SheetOS-Live.xlsx
python3 -m pip install formualizer==0.18.0
python3 excel/live/recalculate.py
```

The short suite checks integer arithmetic, partial and repeated page commits, fill fallback, key transitions, scanline byte order and 60,000 cold-boot cycles against [rv.mjs](../../rv.mjs). It also reads the saved system workbook, checks all power-on pages and function definitions against the build, and boots the extracted formulas to the shell. The independent test reads the saved names, bank data, group hints and latch formulas. Formualizer requires the named functions to be bound in a `LET`. Python supplies the previous cell values, runs two batches with delayed and duplicated page updates, and verifies the full state hashes. No workbook is modified.

Long tests start at reset. Each writes a JSON record under `outputs/live`. Run these against the same build used to generate the reference hashes. Unstripped ELF debug paths can change disk images.

```sh
node excel/live/verify.mjs shell
node excel/live/verify.mjs unix
node excel/live/verify.mjs scalar
node excel/live/verify.mjs frames
node excel/live/build.mjs --private
node excel/live/verify.mjs private
node excel/live/verify.mjs keys
```

- `shell` compares register, CSR, device and dirty page state at every batch boundary through the full-disk prompt.
- `unix` boots the utilities disk, sends `ls` and `check`, and requires `check: PASS` and a returning prompt.
- `scalar` runs the game to its first frame with page fills disabled.
- `frames` uses a different batch size, enables page fills, acknowledges the first frame and compares both expanded images with QEMU.
- `private` reads the cold state, page contents and 66 functions directly from the private workbook before running the two-frame test. It checks every expression against the trusted generator before evaluation.
- `keys` uses the private workbook with `-trace` added to the command. Enter 4 when acknowledging frame 2, -4 at frame 6 and zero at every other frame. The verifier checks the guest tick, turning angle, input acknowledgement and expanded pixels of eight frames against [the keyboard trace](keyboard.json). It advances one more frame to flush the eighth UART record. Use a cycle limit of 68,000,000 for this sequence.

To repeat the keyboard reference on the original disk, run `node play.mjs keys` with QEMU available. The result is `outputs/rv/keyboard.json`. QEMU can have the next frame waiting in the driver when the host sees a publication. The test times its two events for that pipeline and checks the guest's reported angle on each tick. A mistimed event fails the test.

The saved private workbook passed the eight-frame comparison in the host evaluator. With tracing enabled, frame 3 changed at cycle 51,053,683. The angle decreased for four ticks, then held at 989,855,744 on frames 7 and 8. Frame 8 arrived at cycle 59,418,227. After frame 9 the CPU checksum was `0B153BC3` at cycle 61,080,977. The trace writes to the UART and changes cycle counts relative to the input-free run.

The long-run [test evaluator](eval.mjs) translates only the generated Excel expression subset to JavaScript. Use trusted generator output only. The host test harness selects pages to recalculate and reads results. It supplies no instruction implementations to the workbook. See [the older boot test](../README.md) for the separate acyclic kernel regression.

The kernel and utilities derive from [MIT xv6](../../sys/xv6/LICENSE). The [pinned sources](../../pins.json) identify the guest toolchain and third-party software.
