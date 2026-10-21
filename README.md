# SheetOS

A Unix-like guest OS for a computer implemented in Google Sheets formulas.

No Apps Script executes the machine. The browser is a monitor and keyboard.
The new execution target is single-hart RISC-V with a compiled xv6 kernel and ordinary userspace ELF executables.

## Status

This branch is an implementation in progress. It is not the completed code30 release.

Verified inside Google Sheets:

- 119 exact 64-bit arithmetic cases.
- 136 decoded RV64I/M integer instruction cases.
- 4096-byte page retention and writes.
- Repeated clock pulses are idempotent; pause retains execution state.
- A complete 320x200 RGBA framebuffer was read back: 256,000 bytes across 125 chunks, with a matching checksum.
- An unacknowledged frame remains frozen while later clock pulses advance.

[Live hardware benchmark](https://docs.google.com/spreadsheets/d/1KnM3yHAQGN9sHvVsItiGV1Ed6oKPWGE_gfBMgRtFfPw/edit) (account access required).
It displays a transfer test pattern, not DOOM. Raw measurements and limits are in [proof.json](proof.json).

Built and tested separately on the host:

- A transactional RV64 reference emulator: integer instructions, privilege, traps, Sv39, timer interrupts, UART, PLIC and virtio block.
- The compiled xv6 kernel reached its shell after 19,150,045 reference-machine steps.
- A 64 MiB disk with large-file support and a compiled userspace environment.
- The real doomgeneric engine links as a RISC-V ELF executable against guest file, memory, time, display and input interfaces.
- A canvas peripheral with keyboard queues, complete-frame checksums, acknowledgements and quota backoff.

Still required before claiming the full OS runs in Sheets:

- Integrate the complete privileged CPU, MMU, bank commits and device bus into the live formula machine.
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
node build.mjs test
node build.mjs doom
node build.mjs build
node boot.mjs outputs/rv/kernel.elf outputs/rv/fs.img 30000000
```

`boot.mjs` is explicitly a reference test, not the production spreadsheet runtime.
Guest images and their hashes are written to `outputs/rv`.
The workbook authoring command `node f.mjs bench outputs/code23/Bench.xlsx` additionally needs `@oai/artifact-tool`; it is not a runtime dependency of the guest or viewer.

The pinned xv6 source is in `sys/xv6`, with its MIT license and source layout retained.
The port adds large files, seek, rename, virtual time, framebuffer/input devices, and disables allocator debug poisoning.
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
