# SheetOS

SheetOS is a single-hart RV64 port of MIT's xv6 Unix. [SheetOS Live](excel/SheetOS-Live.xlsx) implements the CPU, memory, disk and peripherals with Excel formulas. In a host evaluator the formulas booted xv6 and passed its Unix checks. With the private guest disk, the formulas ran DOOM and matched QEMU across eight frames with keyboard input. **A complete run in Microsoft Excel is still unverified.**

## Try the Excel workbooks

- [SheetOS-Live.xlsx](excel/SheetOS-Live.xlsx) starts from reset with a writable disk and 21 Unix programs. Open it by itself in Microsoft 365 desktop. Follow the [first-run checks](excel/live/README.md#first-five-minutes-in-desktop-excel) before running a long calculation. For the game, [build a private workbook](excel/live/README.md#package-an-existing-guest) with `node excel/live/build.mjs --private` after building the guest.
- [SheetOS-Boot.xlsx](excel/SheetOS-Boot.xlsx) translates the compiled kernel into named Excel formulas. Open the file in desktop Microsoft 365 and press F9. Inspect PID 1 on **Memory**. Try changing the first banner byte in `Console!B19` or the superblock magic in `Disk!B19` and watch the resulting guest RAM.
- [SheetOS-Probe.xlsx](excel/SheetOS-Probe.xlsx) measures a fixed RV32I loop and tests whether a circular counter survives a save and reopen. Open it separately because iteration settings can affect other workbooks.

All three files are macro-free. The older [Boot and Probe workbooks](excel/README.md) were recalculated in Aspose.Cells. For Live, an independent engine checked two 128-cycle batches from the saved workbook, including the page commits. Desktop Excel timing, iteration order and save/reopen behavior remain unverified.

## Open in the cloud

[Open SheetOS in GitHub Codespaces](https://codespaces.new/saptarshihalder/SheetOS?ref=main) and let setup finish. The first build installs QEMU, verifies Zig 0.14.1 and the IWAD, compiles the OS and 22 programs, and runs two independent cold boots. To repeat it on x86-64 Debian or Ubuntu, run `bash setup.sh` with Node 22 or later.

Run `node play.mjs serve` and open port **8080** from the Ports panel in a browser tab. Keep it private. This is one shared guest console per server. Click **Play DOOM** to start E1M1, or type `help`, `ps`, `ls /bin` or `check`. Click the canvas for keyboard focus. W/S move, A/D turn, F fires, E uses, Escape opens the menu, Enter selects, and Y/N confirm or cancel. Ctrl+C in the host terminal ends the test session. The test disk is disposable.

The browser receives completed RGBA pixels and sends keys and shell input. The QEMU process runs in the development environment. This is an independent reference machine. The spreadsheet targets use worksheet formulas for execution.

[Actions](https://github.com/saptarshihalder/SheetOS/actions/workflows/code1.yml) runs the same setup. The `code25-guest` artifact contains the kernel, disk, DOOM ELF, build hashes, kernel test log, input and frame trace, and final raw RGBA frame. These outputs can always be rebuilt. Push changes before deleting a Codespace.

## Status

The Excel and Google Sheets targets have different runtimes and test coverage.

### Excel formula tests

- The live CPU fetched instructions from RAM and reached the full-disk prompt after 1,785,024 cycles. The comparison with the reference machine covered 6,960 batch boundaries. The smaller utilities disk reached its prompt after 1,765,742 cycles.
- On the utilities disk, `ls` returned to the prompt at cycle 5,340,922. After `check` printed `check: PASS`, the shell was ready again at cycle 83,365,396.
- On the full disk, the first two E1M1 frames were published at cycles 47,735,500 and 49,356,694. Their expanded RGBA hashes matched [QEMU](excel/measurements.json).
- The [keyboard replay](excel/live/keyboard.json) pressed Right after frame 2 and released it after frame 6. The player turned for four ticks and then stopped. All eight image hashes, ticks, viewing angles and key acknowledgements matched the reference.
- The independent saved-file test checked RESET, RUN, HOLD, UART output, delayed page commits and scanout. A host harness supplied the calculation order. [Check a copy saved by Excel](excel/live/README.md#audit-a-saved-copy) to compare the CPU, RAM, disk and framebuffer.
- [Run instructions, verification commands and machine limits](excel/live/README.md)

### Google Sheets prototype

Verified inside Google Sheets:

- 119 exact 64-bit arithmetic cases.
- 136 decoded RV64I/M integer instruction cases.
- 82 complete CPU-state cases, including Sv39, traps, atomics, timer interrupts and device operations.
- 44 page-translation and 42 memory-transaction cases, plus 80 device-bus cases.
- A connected six-instruction formula machine stored and reloaded RAM, added the result, and entered WFI with six committed retirements.
- 4096-byte page retention and writes.
- Repeated clock pulses are idempotent; pause retains execution state.
- A complete 320x200 RGBA framebuffer was read back: 256,000 bytes across 125 chunks, with a matching checksum.
- An unacknowledged frame remains frozen while later clock pulses advance.

[Live hardware benchmark](https://docs.google.com/spreadsheets/d/1KnM3yHAQGN9sHvVsItiGV1Ed6oKPWGE_gfBMgRtFfPw/edit) (account access required).
It displays a transfer test pattern, not DOOM. Raw measurements and limits are in [proof.json](proof.json).
[Connected CPU integration fixture](https://docs.google.com/spreadsheets/d/1XSplsKdd6Z805LaabTdiiamy1dESfD_i4sU_bW8Gd78/edit) (8 KiB RAM, not an OS boot).

Built and tested separately on the host:

- A transactional RV64 reference emulator: integer instructions, privilege, traps, Sv39, timer interrupts, UART, PLIC and virtio block.
- The compiled xv6 kernel reached its shell after 1,785,024 reference-machine steps, down from 6,821,002 at `3453d40`.
- In a controlled QEMU run, the average cost of a gameplay frame fell from 10.20 million to 1.59 million instruction dispatches. All 13 expanded frame hashes matched [the baseline](excel/measurements.json).
- A 64 MiB disk with large-file support and a compiled userspace environment.
- A cold QEMU boot runs doomgeneric as a RISC-V ELF through the ordinary shell and loads the shareware WAD from the guest disk. The test sends key presses through the keyboard mailbox, verifies position, direction and ammunition changes, checks complete frames and releases all keys.
- Compiled `help` lists the installed programs. `ps` reads a kernel snapshot of process state, timer ticks and address-space size. Shell commands fall back to /bin, and >> appends under the inode lock.
- Independent QEMU cold boot passed 377 libc checks and the Unix guest suite: preemption, isolation, large files, seek, pipes, EOF and ordinary ELF execution. [CI evidence](https://github.com/saptarshihalder/sheetOS-1/actions/runs/39575953914).
- A canvas peripheral with keyboard queues, complete-frame checksums, acknowledgements and quota backoff.

Still required before claiming the full OS runs in Sheets:

- Validate the connected privileged CPU, MMU, bank commits and device bus at kernel scale; component tests are not a boot.
- Cold-boot xv6 and its shell in that machine.
- Execute the real Unix, recovery, isolation and DOOM replay tests there.
- Publish the public template and configured viewer.

Host tests and a compiled DOOM binary do not establish any of those live claims.
There is no promised frame rate. Connector timings include network/service overhead.

## Build the guest

Use Node 22 or newer. Download Zig 0.14.1 from the URL in `pins.json`, verify its SHA-256, and set `SHEET_CC` to its executable.
The default Windows path is `../tools/zig-x86_64-windows-0.14.1/zig.exe`.

```sh
node rv.mjs test
node ins.mjs test
node f.mjs test
node view/io.test.mjs
node frame.test.mjs
node build.mjs test
node cpu.mjs test
node mem.mjs test
node dev.mjs test
node oracle.mjs test
node build.mjs doom
node build.mjs build
node excel/check.mjs
node excel/live/test.mjs
node play.mjs
node boot.mjs outputs/rv/kernel.elf outputs/rv/fs.img 30000000
```

`boot.mjs` is explicitly a reference test, not the production spreadsheet runtime.
`oracle.mjs` runs the same binaries under an independent QEMU CPU. Set `SHEET_QEMU` if it is not on PATH.
Guest images and their hashes are written to `outputs/rv`.
The workbook authoring command `node f.mjs bench outputs/code23/Bench.xlsx` additionally needs `@oai/artifact-tool`; it is not a runtime dependency of the guest or viewer.

The pinned xv6 source is in `sys/xv6`, with its MIT license and source layout retained.
The port adds large files, seek, rename, virtual time and framebuffer/input devices. The current allocator lazily supplies untouched physical pages, retaining normal user-page zeroing; kernel mappings use 2 MiB leaves where possible. These reduce sparse-memory initialization work without moving guest execution out of Sheets.
The pinned doomgeneric source is in `sys/doom` under its original GPL license.
The first engine build has no audio. The existing shareware IWAD remains separate game data.

## Peripheral

Serve `view/` as static files. Configure a Google OAuth web client with that site's origin, enable the Sheets API, and enter the client ID and an editable machine spreadsheet URL.
Tokens remain in browser memory. The client reads committed pixels and writes designated input/control ranges only.

Movement: WASD or arrows. Fire: Ctrl or F. Use: Space or E. Enter starts; Escape opens the menu.
Key combinations, held keys and focus-loss release are supported.
The protocol, hardware boundary and milestone gates are documented in [machine.md](machine.md).

## Legacy

`os.mjs`, `sheet.mjs`, `wasm.mjs` and the old `SheetOS.xlsx` are preserved prototype material.
Their shell-command dispatch, native game checkpoints and reference-only features are not evidence for the new OS.
The project was inspired by [Freak in the Sheets](https://github.com/kognise/freak-in-the-sheets).
The new kernel is derived from [MIT xv6](https://github.com/mit-pdos/xv6-riscv); the game port uses [doomgeneric](https://github.com/ozkl/doomgeneric).
