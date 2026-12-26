# xv6 startup in Excel

For the writable machine and the shell, see [SheetOS Live](live/README.md). The rest of this page covers the older, bounded boot test and the speed probe.

[Boot workbook](SheetOS-Boot.xlsx) · [Throughput and iteration probe](SheetOS-Probe.xlsx) · [Raw host measurements](measurements.json)

The workbook starts at the RV64 kernel entry point and runs through the **first virtio disk read**. xv6 prints its banner, builds page tables, enables Sv39, initializes the process table and disk driver, creates PID 1, and switches to its kernel stack. In `forkret`, the process calls `fsinit` and requests the filesystem superblock.

The CPU pauses immediately after the queue notification. Excel formulas then transfer 1,024 bytes from the disk window to guest RAM, write a completion and raise the virtual interrupt. Interrupt delivery, the rest of filesystem initialization, loading `/init`, the shell and DOOM are still ahead. PID 1 is running kernel code here.

## Reproduce the run

Download the raw `.xlsx` file and open it in current desktop Microsoft 365 with `LAMBDA` and `REDUCE`. Close other workbooks before timing. The file contains no macros, external links, cached boot results or circular clock formulas. Let Excel finish the initial calculation. F9 runs from reset.

1. On **Console**, look for **xv6 kernel is booting**, PC `8000B45C`, 32,303 instructions and Supervisor mode. Type `Z` into B19 and recalculate. The UART should print **Zv6 kernel is booting**. Clear B19 to restore the kernel data.
2. **Memory** should show `satp = 8000000000080291`, PID 1, Running, queue size 8 and device status 15. Choose Write in E11. The first kernel stack at `3FFFFFD000` maps to physical `80297000`. Change B11 to `3FFFFFC000` to hit its guard page. G11 should say **Blocked**. Try Execute and Write at `80000000`. Only Execute should succeed. The inspector never commits any access bits.
3. **Disk** should show magic `10203040`, 65,536 filesystem blocks, sector 2 and buffer `80203100`. The used length is 1,025 bytes including a one-byte status of zero. Type `89ABCDEF` in Disk B19 to change the input medium. The value at B7, read back from the completed buffer, should change. Clear B19 to restore the original bytes.
4. Change **Timing** B7 to stop earlier. A budget of 1 executes nine instructions in machine mode. Use 14,592 with page fill ON for a full run. Each row after the stop holds the last state.

| Block budget, fill ON | Instructions | Next PC | Next operation |
|---:|---:|---|---|
| 2,665 | 4,828 | `80001D10` | First call to `kvmmap` |
| 8,421 | 19,081 | `80002068` | Install the kernel page table |
| 8,432 | 19,100 | `80003248` | Initialize processes under Sv39 |
| 11,792 | 24,149 | `8000AE78` | Initialize the virtio disk |
| 12,271 | 27,020 | `800035BC` | Create the first process |
| 13,506 | 31,064 | `800046E0` | Enter the scheduler |
| 13,615 | 31,231 | `80004854` | Run `forkret` on the new stack |
| 13,721 | 31,400 | `80006108` | Start filesystem initialization |
| 14,369 and up | 32,303 | `8000B45C` | Service the disk notification |

With `Timing!B24` OFF the workbook intentionally stops at the first `kvmmap` to keep individual stores within Excel's text limit. Compare 3,240 blocks OFF with 2,665 ON. Both runs execute 4,828 instructions and clear the same page. The packed states are 15,001 and 2,223 characters respectively.

To measure throughput, time F9 until Excel is ready, repeat three times and put the median seconds in `Timing!D7`. Record the Excel version, processor, budget, fill setting and `Timing!G7` rate. Clear D7 between settings. Rates include held rows and the display formulas. A volatile `0*NOW()` requests recalculation without supplying guest time.

## Inspect the machine

[compiler.mjs](compiler.mjs) splits selected kernel functions into 1,790 blocks at branch targets, memory operations, control transfers, page boundaries and a width limit of 12 instructions. It compiles the ELF machine words into named `LAMBDA` functions. `LET` forwards intermediate register values. The generator never runs the guest to decide which path to take.

- **Blocks** links short Excel names to PCs, functions, original words and memory operands. Formulas → Name Manager exposes the generated arithmetic and branches.
- **Pages** contains 2,048 initial 4 KiB pages covering the low 8 MiB of guest RAM. Each page stores 512 little-endian words in hex, with the most significant digit of each word first.
- **Clock** starts with the reset state in B2. Column F uses the PC to select a block. Columns G through K translate fetches and L through Q handle data accesses. Column R holds an additional group of executable pages to stay under Excel's formula length limit. B publishes one state per row. The workbook uses 1,818 named formulas.
- **CPU** unpacks the final CPU state. Each clock state holds the PC, count, 32 integer registers, 12 control registers, privilege, UART, device registers and changed memory. Integers use two 32-bit halves and 16-bit multiplication limbs.
- **Source** identifies the input ELF and includes the xv6 license. Instructions are immutable. The workbook accepts only known PCs with executable identity mappings once paging is active. Invalid translations stop evaluation with an error. General fault and trap handling is pending.

[paging.mjs](paging.mjs) implements the supervisor address range used by xv6. Each level gets its own cell. The walker checks page validity, access permissions and superpage alignment. It commits Accessed and Dirty updates in order. The stack and trampoline use 4 KiB pages. Kernel text, data and the interrupt controller use 2 MiB pages.

[fill.mjs](fill.mjs) recognizes an 11-instruction loop by its machine words. An aligned, untouched page of writable identity-mapped RAM can be filled in one row representing 64 trips or 704 guest instructions. The guard checks privilege, access configuration, length, bounds and timer deadline. A page pattern costs 22 characters instead of 12,800 characters of separate stores. Word overrides take precedence over page patterns. The full run combines twelve page fills.

[devices.mjs](devices.mjs) implements the interrupt controller and disk registers used at startup. [dma.mjs](dma.mjs) generates the **DMA** sheet. It follows the queue addresses and three descriptors from guest RAM and validates the request. The only medium in this file is the first 4 KiB of the built `fs.img`. It supports the first aligned, direct 1 KiB read. A write, malformed chain, out-of-range buffer or missing sector fails closed. B164 contains the packed state after completion, including the pending IRQ. No host function services the request during recalculation.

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

The generator writes to `outputs/excel/`. [check.mjs](check.mjs) evaluates the emitted expressions with a small [formula interpreter](evaluator.mjs) and compares them with [rv.mjs](../rv.mjs) at every block boundary. The comparison covers PC, count, integer and control registers, privilege, UART output, device registers and 7,113 touched RAM words at the first notification. The DMA test compares all resulting memory and device changes with the reference device. A second compilation checks the first 4,828 instructions individually. Additional tests cover 306 Sv39 access combinations, invalid requests, page fills and the RV32I loop.

[recalculate.py](recalculate.py) is an optional independent check using Aspose.Cells for Python via .NET. It reads the saved files and never writes them back. The recorded check used `aspose-cells-python==26.12.0`. Run `python3 excel/recalculate.py excel` with that package installed to verify the checked-in copies. Omit the last argument to test a rebuild. Both test programs compare against [trace.json](trace.json). The digest for each fill mode covers **14,593 packed states**, starting at reset and including held rows. The input is uppercase ASCII with a single newline between states and no trailing newline. A separate digest covers the packed state after DMA. These checksums are test inputs only. The workbook generator never reads them. The independent test also changes the disk magic and banner, probes a guard page and checks the three Burst outputs above. This checks a second formula engine. Microsoft Excel compatibility still needs a desktop run.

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

## Remaining work

The state grows to 28,837 characters at notification and 32,087 after the transfer, leaving 680 characters. Excel's cell limit is 32,767 characters. The next disk block would overflow it.

1. Flush modified words to page cells, keep the previous bank readable, and publish the next state only after every changed page acknowledges the same generation. Test interrupted calculations, repeated F9 and reopening.
2. Handle the pending disk interrupt. Check the trap frame, interrupt acknowledgement, used-ring consumption and wakeup of PID 1 against the reference machine.
3. Expand the disk window to the full filesystem. Verify `/init` and its executable pages before translating user code. Boot the shell, run `check`, then compare input-driven frames with the host measurements above.
