# SheetOS Live

[Download the system workbook](../SheetOS-Live.xlsx) · [Inspect the CPU](cpu.mjs) · [Run the tests](test.mjs)

The live machine fetches RV64 instructions from its current memory. A user program can occupy RAM that held something else a moment earlier. That lets xv6 load an executable with the same disk driver and page-table code it uses on the reference machine.

The checked-in workbook contains the xv6 kernel, a fresh filesystem and 21 programs. It excludes game data. The builder can also take the project's full guest disk. Every new workbook starts at the kernel entry point, with empty registers, a zero cycle count and the disk's power-on contents. There is no saved emulator session, screen recording, add-in, macro or external data connection.

**Verification boundary.** A host evaluator runs the generated formulas for long tests. A second engine tests formulas read back from the saved file. Neither test measures Microsoft Excel. Desktop calculation order, throughput and save/reopen behavior still need an Excel run. Treat this as an experimental workbook and keep a clean copy.

## First five minutes in desktop Excel

1. Close other workbooks. Open the download in an up-to-date Microsoft 365 desktop with `LAMBDA`, `LET`, `REDUCE` and `SEQUENCE`. Record the previous settings. Use manual calculation, enable iteration and start with 32 maximum iterations and a maximum change of 0.001. Excel can share these settings across open books.
2. On **Control**, leave the clock at RESET and press F9. Wait for calculation to finish. Set the stop cycle to **128**, select RUN and press F9. Repeat F9 if pages are still committing. Compare the table below.
3. Switch to HOLD and press F9. Wait for **Engine B6** to show TRUE. Save a copy, close it and reopen it. Compare the cycles, PC and CPU checksum again. Stop here if the state changes. Never reset a copy you want to preserve.
4. Set the stop cycle to **2,000,000**, select RUN and press F9. Each calculation can run multiple batches. Start small and time one calculation before raising the batch size or iteration count. Guide has a timing table. A long calculation can make Excel unresponsive.
5. At the shell prompt, leave `ls` in B13, set Send ID to 1 and raise the limit to 6,000,000. Use F9 until the next prompt. For `check`, set the command, raise Send ID to 2 and increase the limit again. The large-file test takes many more cycles. The protection test intentionally faults one child.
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
node excel/live/build.mjs outputs/private outputs/rv
```

The first workbook goes to `outputs/excel/SheetOS-Live.xlsx` with a utilities-only filesystem. The second goes to `outputs/private/SheetOS-Live.xlsx` with the chosen directory's `kernel.elf` and `fs.img`. Both outputs are gitignored. Package only disks you are authorized to use. The guest code and data licenses still apply. The workbook is self-contained once written. Close the build tools before running it.

On the full disk, start from reset. At the **first** prompt, enter `doom -warp 1 1 -nosound -step`, raise Send ID from 0 to 1 and set the cycle limit to 52,000,000. This is the input sequence for the [reference measurements](../measurements.json). The game opens its data through xv6. Each published frame stops the clock. Inspect Screen before setting Ack frame to the displayed frame number. The next calculation deposits the acknowledgement and any key event in the guest mailbox.

| Key | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Action | Up | Down | Left | Right | Fire | Use | Enter | Escape | Y | N |

Enter a positive code to press a key, its negative to release it, or zero to send no event. Wait for Engine B15 and B16 to agree before sending another key. An unread event stays in the mailbox. The display reads all 320 × 200 indices and the current RGBA palette from the published bank. It rounds RGB channels to six levels for Excel's 216 conditional formatting rules. The frame tests below use all original color bits.

## What one calculation does

- **Engine B2** holds the scalar machine state. A batch uses `REDUCE` to advance up to the selected number of steps. The cycle limit, prompt flag, frame counter and a write-log limit can stop it early. Engine B4 keeps iteration numeric. The clock never uses wall time as a guest input.
- **Banks** has 32,768 RAM pages and 16,384 disk pages. A page holds 4,096 bytes as hexadecimal 64-bit words, plus an eight-digit generation. An untouched zero page needs just the generation. A complete register never passes through a floating-point number.
- **Stores** prepend the aligned physical address and the full merged word to a log. Loads check that log first. A page replays matching writes oldest first, then tags itself with the resulting cycle. The CPU waits for every affected page to carry the right tag. Repeating a page calculation is safe. A one-bit hint per MiB narrows the work each iteration. A stale hint can delay a commit but cannot acknowledge it.
- **Page fills** are optional. Guide B40 controls a specialization of the compiler's eleven-instruction loop. The fast path checks the actual instruction bytes, register values, translation paths, interrupt deadline and remaining cycle budget. It advances all 704 instructions of a 4 KiB fill at once, records one repeated word and ends the batch. A changed instruction, an imminent timer or a partial fill falls back to ordinary execution.
- **Devices** implement the UART, supervisor interrupt controller, timer, xv6's three-descriptor virtio requests, frame acknowledgements and key events. The disk controller follows descriptors in guest RAM and can read and write the filesystem.
- **Limits** include one hart, an absolute stop cycle up to 4,000,000, a rolling 1,024-byte UART window and a 96-character ASCII command field. Automatic prompt detection watches for the UART bytes `$ ` and can also stop on that sequence in program output. This machine targets the included xv6 build and its low Sv39 address range. It has no general hardware compliance claim, compressed instructions, floating-point ISA, audio output or real-time guarantee.

## Reproduce the checks

```sh
node excel/live/test.mjs
node excel/live/build.mjs
python3 -m pip install formualizer==0.18.0
python3 excel/live/recalculate.py
```

The short suite checks integer arithmetic, partial and repeated page commits, fill fallback, key transitions, scanline byte order and 60,000 cold-boot cycles against [rv.mjs](../../rv.mjs). It also boots the utilities disk to the shell. The independent test reads the saved names, bank data, group hints and latch formulas. Formualizer requires the named functions to be bound in a `LET`. Python supplies the previous cell values, runs two batches with delayed and duplicated page updates, and verifies the full state hashes. No workbook is modified.

Long tests start at reset. Each writes a JSON record under `outputs/live`. Run these against the same build used to generate the reference hashes. Unstripped ELF debug paths can change disk images.

```sh
node excel/live/verify.mjs shell
node excel/live/verify.mjs unix
node excel/live/verify.mjs scalar
node excel/live/verify.mjs frames
```

- `shell` compares register, CSR, device and dirty page state at every batch boundary through the full-disk prompt.
- `unix` boots the utilities disk, sends `ls` and `check`, and requires `check: PASS` and a returning prompt.
- `scalar` runs the game to its first frame with page fills disabled.
- `frames` uses a different batch size, enables page fills, acknowledges the first frame and compares both expanded images with QEMU.

The long-run [test evaluator](eval.mjs) translates only the generated Excel expression subset to JavaScript. Use trusted generator output only. The host test harness selects pages to recalculate and reads results. It supplies no instruction implementations to the workbook. See [the older boot test](../README.md) for the separate acyclic kernel regression.

The kernel and utilities derive from [MIT xv6](../../sys/xv6/LICENSE). The [pinned sources](../../pins.json) identify the guest toolchain and third-party software.
