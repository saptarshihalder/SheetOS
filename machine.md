# SheetOS machine 1

The code22 workbook is the preserved prototype. The new machine boots compiled xv6 and ordinary ELF64 RISC-V programs. `rv.mjs` is a host reference for testing, never the production execution path. Passing host tests does not establish spreadsheet execution.

One hart, RV64IMA plus Zicsr/Zifencei, M/S/U, Sv39, Sstc. C/F/D are disabled in both C and assembly builds. Every guest register is unsigned 64-bit, including wrapping and signed division overflow. Formula implementations use two 32-bit halves and 16-bit multiplication limbs. RAM is 128 MiB at 0x80000000, 4 KiB pages, with absent pages reading zero. The disk is 64 MiB. UART is 0x10000000, PLIC 0x0c000000 and virtio block 0x10001000. No Apps Script or browser guest execution is permitted.

## Commit

The virtual timebase is 10,000,000 ticks per virtual second, matching QEMU virt. A CPU cycle adds one timer tick, including WFI steps. Timer interrupts are requested every 100,000 ticks (10 virtual milliseconds). This nominal virtual frequency is not a wall-clock speed claim. `clockms` divides the time CSR by 10,000; sleep rounds to the 10 ms scheduler tick.

CPU state, page writes, page-table A/D changes, device queues, interrupt state and disk writes belong to one epoch. Readers use the committed version. Prepare writes, collect real bank acknowledgements, then publish the new epoch. A repeated pulse is idempotent. Faulting instructions discard their uncommitted changes before committing the trap. Disk completion follows committed DMA/status/used-ring writes. WFI advances virtual time to interrupt delivery; PAUSE stops virtual time. Save/reopen must recover the last committed epoch.

## Excel kernel startup

[The Excel build](excel/README.md) translates a subset of the RV64 kernel from the same ELF. It uses the first 8 MiB of physical memory and an ordered chain of formula results. Each recalculation starts from reset. The first 32,303 instructions include the switch to Sv39 and the first process context switch. Supervisor page walks check execute, read and write permission and update the Accessed and Dirty bits. An invalid translation stops the workbook. Guest trap delivery and persistent epochs are pending.

The first write of zero to the queue notification register at `0x10001050` freezes the CPU and starts the DMA sheet. It follows the available ring and a direct three-descriptor chain. The disk window holds bytes 0–4095 of the actual build. The supported transaction reads 1 KiB into an aligned RAM buffer. It writes the status byte and used-ring entry before publishing the used index and interrupt status. `DMA!B164` is the state after the transfer, before the next CPU instruction. There is no interrupt handler execution, mutable disk or general queue service in this workbook yet.

## Guest framebuffer

The QEMU and reference machines read `sheet_io` from guest RAM. For a published frame, read the version at byte 4 and the front bank at byte 24. The bank starts at byte `816 + front * 256000`. Version 1 contains 256,000 RGBA bytes. Version 2 contains 64,000 row-major indices and 256 four-byte RGBA entries with guest gamma correction already applied. The bank stride stays the same.

Validate the Adler-32 at byte 28 over the entire packet, including the palette in version 2. Expand the indices for display and hash the resulting RGBA bytes when comparing versions. Read a stable sequence number and acknowledge the frame only after validation. This changes the internal guest transport. The Google Sheets browser protocol below still carries RGBA.

## Browser peripheral

The client reads `OUT!A1:O1`, `OUT!A2:A126` and `OUT!B2`. The header is version, boot ID, frame ID, width, height, RGBA8, chunk count, byte count, Adler-32 hex, input ack, pulse ack, state, cycles, guest ticks, UART ack. Each pixel chunk is 2048 bytes represented as 4096 hex characters. OUT!B2 is committed UART text. Every frame remains immutable until acknowledged. A decoder checks all lengths, dimensions and the checksum before presenting it.

The client writes only `IN!A1:J1` and `IN!A3:C66`. The control row is version, boot ID, pulse, frame ack, last event sequence, held-key mask, event count, UART sequence, UART UTF-8 hex, RUN/PAUSE/STEP. The input table has up to 64 unacknowledged [sequence, down/up/reset, key] events. Keys 1..8 are up, down, left, right, fire, use, enter, escape. Bit key-1 is the held-key mask. Reset clears every held key. Keyboard events and UART input are consumed exactly once. Reconnect begins with a reset. A boot-ID change resets acknowledgements.

Read and write batches have a minimum 1500 ms cadence. Errors never advance acknowledgements. Rate limiting backs off. Client code may decode hex, validate checksums, copy already rendered RGBA pixels to a canvas, and enqueue input. It may not emulate instructions, run a WASM engine, calculate game state or synthesize game frames. Clock pulses only request formula evaluation.

## Guest

xv6's upstream license and source layout are retained. The port disables allocator poison fills, retains user-page zeroing, uses 16 processes and one CPU, and adds double-indirect file support. User program loading, scheduling and syscalls remain kernel work. Large-file truncation and crash recovery are acceptance requirements. DOOM must cold-start from its ELF and WAD through the same loader/filesystem as other programs. No native post-initialization game checkpoint is a cold boot.

## Evidence

code23 is complete only after actual Google Sheets arithmetic/page/frame benchmarks. code24 requires live instruction/state comparisons. code25 requires a live xv6 shell and involuntary preemption. code26 requires real Unix/storage tests. code27 requires a newly generated DOOM frame. code28 requires complete frame/input transport. code29 requires replay/isolation/recovery evidence. code30 requires a verified public template and viewer. Unmeasured fields remain unmeasured; no synthetic pass or FPS counter is accepted.
