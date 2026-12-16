# xv6 startup in Excel

[Boot workbook](SheetOS-Boot.xlsx) · [Throughput and iteration probe](SheetOS-Probe.xlsx) · [Raw host measurements](measurements.json)

The boot workbook starts at the compiled RV64 kernel's entry point. It changes privilege, initializes the console, runs `printk`, allocates a page and clears it. The last state is the first call to `kvmmap`. This is early kernel startup. Paging, disk I/O, user processes, the shell and DOOM still require the host machines.

## Reproduce the boot test

Download the raw `.xlsx` file and open it in current desktop Microsoft 365 with `LAMBDA` and `REDUCE`. Close other workbooks before timing. No macros, external programs or iterative calculation are needed for Boot.

1. In **SheetOS-Boot.xlsx**, press F9. `Console!B7` should print **xv6 kernel is booting**. Check the PC, instruction count and privilege against the table.
2. Enter `Z` in `Console!B19` and recalculate. This changes the initial byte in a page of kernel data. The UART should now print **Zv6 kernel is booting**. Clear the input to restore the ELF data.
3. Set `Timing!B7` to 1 and recalculate. The count should be 9 and the CPU should still be in machine mode. Try 256, 1,024 and 2,048. Every recalculation begins at reset. Rows beyond the budget forward the last state unchanged.
4. At 2,048, switch `Timing!B24` between ON and OFF. Compare how many rows change the instruction count on **Clock**. The two paths must agree on the PC, registers, output and contents of the page.

| Expected at 2,048 blocks | Page fill ON | Page fill OFF |
|---|---:|---:|
| Next PC | `80001D10` | `80001D10` |
| Privilege | Supervisor | Supervisor |
| Instruction count | 4,828 | 4,828 |
| A0, page address | `80291000` | `80291000` |
| Rows that execute code | 1,439 | 2,014 |
| Final state length | 2,207 | 14,985 |

To measure, wait for Excel to finish the initial calculation. Time F9 until Excel is ready, repeat three times and put the median seconds in `Timing!D7`. For short runs, time ten recalculations together and divide by ten. Record the Excel version, processor, budget, page fill setting and `Timing!G7` rate. Clear D7 between settings. Rates include workbook overhead and all the held rows. A volatile `0*NOW()` requests recalculation without supplying guest time.

### How the formulas work

[compiler.mjs](compiler.mjs) reads the ELF symbols and machine words of the early kernel functions. It splits them at control transfers, targets, stores and a width limit of 12 instructions. It emits 390 blocks as named `LAMBDA` functions. `LET` bindings forward intermediate register values. Excel selects the next function using the current PC, `MATCH` and `CHOOSE`. Conditional branches depend on live values. The generator never runs the guest to decide which path to take.

- **Blocks** lists each entry PC, function name and original words. Use Formulas → Name Manager to inspect the translated arithmetic and branches.
- **Pages** contains 2,048 initial 4 KiB pages covering the low 8 MiB of guest RAM. Each page stores 512 little-endian words in hex, with the most significant digit of each word first.
- **Clock** starts with the reset state in B2. Each row depends on the preceding row. The state carries the PC, count, 32 integer registers, 11 control registers, privilege, UART and changed memory. **CPU** unpacks the last state. Integers use two 32-bit halves with 16-bit multiplication limbs to avoid loss of precision.
- **Source** identifies the input ELF and includes the xv6 license. This file specializes a fixed kernel build with immutable instructions. An unknown PC fails the lookup. It cannot run arbitrary binaries.

[fill.mjs](fill.mjs) recognizes an 11-instruction loop by its exact machine words. When the loop would fill an aligned, untouched page of ordinary RAM, one formula advances the pointers, count and PC for **64 trips, or 704 guest instructions**. It checks the machine state, access configuration, length, bounds and timer deadline. Otherwise it executes the original store.

A 4 KiB fill would normally leave 512 changed words at 25 characters each. A page marker, five address digits and the 16-digit pattern take 22 characters. Reads check individual word overrides first, then the page pattern, then the ELF image. The tests include a nonzero pattern and an overwrite of half a word so an ignored fill cannot pass just because RAM started at zero.

## Test the limits separately

Open **SheetOS-Probe.xlsx** by itself. Excel can share iteration settings across all open workbooks. Record your current settings first.

- **Burst** specializes a nine-instruction RV32I xorshift loop over one 4 KiB page. Choose rounds in B7, leave B33 at 32 rounds per formula initially, and time F9 as above. Enter seconds in D7. For 1, 256 and 32,767 rounds, B11 should read `00042021`, `54EDA13C` and `A89E4C68`. The last run represents 294,903 loop instructions. Increasing B33 tests longer `REDUCE` calls. This omits dynamic dispatch, paging and traps, so use Boot for kernel throughput.
- **Iteration** tests a separate circular counter. Set Burst rounds to zero. Check that iteration is enabled with a maximum of 32,767. Start at RESET, choose RUN for one calculation and record G7. Choose HOLD, recalculate, save a copy and reopen it in a new Excel session. Compare G7 and restore the original settings. Completing 32,767 loop rounds on Burst says nothing about this circular counter.

Desktop Excel throughput, the counter limit and state retention remain unmeasured. There is no Excel frame-rate estimate.

## Build and verify

Run from the repository root with Node 22+, Python 3 and the [pinned guest toolchain](../README.md#build-the-guest). If you have already run `bash setup.sh`, skip the first command.

```sh
node build.mjs build
node excel/check.mjs
python3 -m venv outputs/xlsx-env
outputs/xlsx-env/bin/python -m pip install XlsxWriter==3.2.9
PYTHON=outputs/xlsx-env/bin/python node excel/build.mjs
```

The generator writes to `outputs/excel/`. [check.mjs](check.mjs) evaluates the emitted expressions with a small [formula interpreter](evaluator.mjs) and compares them with [rv.mjs](../rv.mjs) at every block boundary. A second compilation uses one instruction per block. The comparison covers PC, count, integer and control registers, privilege, UART output and 568 modified RAM words. Additional tests exercise invalid accesses, fill exclusions and the RV32I loop.

[recalculate.py](recalculate.py) is an optional independent check using Aspose.Cells for Python via .NET. It reads the saved files and never writes them back. The recorded check used `aspose-cells-python==26.12.0`. Run `python3 excel/recalculate.py excel` with that package installed to verify the checked-in copies. Omit the last argument to test a rebuild. Both fill modes matched SHA-256 over **all 2,049 packed states** in order, including reset and held rows. It also verified the changed banner byte and all three Burst outputs above. This checks a second formula engine. Microsoft Excel compatibility still needs a desktop run.

## Guest measurements

These are host instruction counts. The reference emulator and QEMU count different events. Compare within a row.

| Host and interval | Baseline | Optimized | Reduction |
|---|---:|---:|---:|
| RV reference, reset to shell | 6,821,002 | 1,785,024 | 73.8% |
| QEMU, reset to shell read | 6,846,307 | 1,809,749 | 73.6% |
| QEMU, shell read to first E1M1 frame | 156,539,097 | 47,094,729 | 69.9% |
| QEMU, mean of 12 later frames | 10,202,651 | 1,590,338 | 84.4% |

The kernel skips unnecessary wakeup scans and uses aligned word copies and fills. The guest now sends a 65,024-byte indexed packet with its palette. The host checks the packet and expands it to RGBA. The old 256,000-byte RGBA path is still supported. See [machine.md](../machine.md#guest-framebuffer).

For each pair of runs, all 13 expanded RGBA hashes and tick counts matched. A repeat gave 69.3% fewer dispatches to launch and 84.4% fewer per later frame. Disk interrupts and host acknowledgements affect counts. The optimized reference machine independently reached the same first frame after **47,735,500 steps from reset**. [measurements.json](measurements.json) includes per-frame dispatch deltas and shared hashes. Build directories appear in ELF debug information, so rebuilding in a temporary path can change the ELF and disk hashes.

### Repeat the comparison

Build both the game and guest as in the main README. Use a plugin-enabled 64-bit Linux QEMU and a matching `qemu-plugin.h`. These measurements used QEMU 10.0.13. Set `SHEET_QEMU` if the executable is outside PATH.

```sh
cc -O3 -fPIC -shared -I/path/to/qemu/include/qemu \
  $(pkg-config --cflags glib-2.0) tools/count.c -o outputs/count.so
node play.mjs count
bash tools/compare.sh
```

The first run writes `outputs/rv/profile.json`. The comparison requires commit `3453d40` in the local Git history. It rebuilds that revision in a temporary directory, supplies the same host harness and adds only the guest's `-step` switch for single ticks and suppressing screen wipes. It writes `outputs/rv/baseline.json` and reruns the current profile. Both boots issue `doom -warp 1 1 -nosound -step` through the shell using a disposable disk overlay. Normal play retains its original timing.

The plugin counts TCG dispatches, including faulting instructions. It records the first `consoleread` entry and each `fbwrite` return site. The first frame includes startup. Every subsequent interval must have exactly one `G_Ticker` call. Kernel counts classify PCs at or above `0x80000000`.

For the independent cold boot, run the following without a checkpoint. The second command can take many minutes.

```sh
node boot.mjs outputs/rv/kernel.elf outputs/rv/fs.img 30000000
node boot.mjs outputs/rv/kernel.elf outputs/rv/fs.img 65000000 '--cmd=doom -warp 1 1 -nosound -step' --frame
```

## Beyond the first page table

The two immediate limits are the 8,192-character formula ceiling for dispatch and the 32,767-character cell ceiling for accumulated writes. Simply adding clock rows will hit both.

1. **Split dispatch by executable page.** Use the translated physical page and in-page PC to select a group of functions. Check execute permission and page identity before using a compiled block. Changed code, pending interrupts and possible faults need a precise instruction-at-a-time path. First milestone: compare every page-table write through the first `satp` switch.
2. **Commit sparse writes in batches.** Put changed pages into a second bank tagged with the next epoch. Keep reading the old bank plus in-flight writes until every modified page acknowledges that epoch. Publish CPU and memory together, then clear the short write log. Test repeated F9, interrupted calculations and reopening before depending on persistence.
3. **Use the same guards for copies and disk transfers.** Fold aligned copies only up to the next page boundary, interrupt or device register. Keep ordinary filesystem reads, privilege checks and process scheduling in the guest. Validate the shell and `check` first, then compare the first frame and subsequent input-driven frames with the reference machines.

Keeping RV64 lets the same executable serve as the test input on all three machines. The RV32I probe measures one possible tradeoff before committing to a second OS port.
