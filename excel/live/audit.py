"""Read cached machine state from a saved SheetOS Live copy. Never recalculates."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import posixpath
import re
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from zlib import adler32


def require(ok, message):
    if not ok:
        raise ValueError(message)


def cell_value(cell, strings):
    if cell.get("t") == "inlineStr":
        return "".join(cell.find("{*}is").itertext())
    value = cell.findtext("{*}v") or ""
    return strings[int(value)] if cell.get("t") == "s" else value


def check_boot(state, changed):
    checks = json.loads(Path(__file__).with_name("boot.json").read_text())
    cycle = str(int(state[10:18], 16))
    require(cycle in checks, "stop at cycle 128 or 256 with a batch size of 128")
    expected = checks[cycle]
    require(sha256(state.encode("ascii")).hexdigest() == expected["stateSha256"],
            "early CPU, peripheral or write log mismatch")
    actual = {tag: sha256(page.encode("ascii")).hexdigest() for tag, page in changed.items()}
    require(actual == expected["changedPages"], "early memory writes differ from the reference")


def load(path, cold=False, boot=False):
    with ZipFile(path) as z:
        files = z.namelist()
        require(not any("vbaproject" in f.lower() or f.startswith("xl/externalLinks/")
                        for f in files), "unexpected embedded code or external links")
        links = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        targets = {n.get("Id"): posixpath.normpath(posixpath.join("xl", n.get("Target"))).lstrip("/")
                   for n in links if n.get("Type").endswith("/worksheet")}
        workbook = ET.fromstring(z.read("xl/workbook.xml"))
        rid = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
        sheets = {n.get("name"): targets[n.get(rid)] for n in workbook.findall(".//{*}sheet")}
        strings = []
        if "xl/sharedStrings.xml" in files:
            strings = ["".join(si.itertext()) for si in ET.fromstring(z.read("xl/sharedStrings.xml"))]
        engine = ET.fromstring(z.read(sheets["Engine"]))
        state = cell_value(engine.find('.//{*}c[@r="B2"]'), strings).upper()
        if cold:
            seed = cell_value(engine.find('.//{*}c[@r="B3"]'), strings)
            require(state == seed, "CPU differs from its reset state")
        # B12 is a formula with a constant address taken from the kernel ELF.
        io = int(engine.find('.//{*}c[@r="B12"]/{*}f').text)
        pages, changed = {}, {}
        with z.open(sheets["Banks"]) as xml:
            for _, row in ET.iterparse(xml):
                if not row.tag.endswith("}row") or row.get("r") == "1":
                    continue
                cells = {c.get("r")[0]: c for c in row.findall("{*}c")}
                if "A" in cells:
                    tag = cell_value(cells["A"], strings)
                    require(tag == f"#{(int(row.get('r'))-2)+0x80000:05X}", f"bad page ID {tag}")
                    value = cell_value(cells["C"], strings).upper()
                    if cold:
                        require(value == cell_value(cells["B"], strings), f"changed bank {tag}")
                    if boot and value != cell_value(cells["B"], strings):
                        changed[tag] = value
                    require(len(value) in (8, 8200), f"no complete cached value for {tag}")
                    pages[int(tag[1:], 16)] = value
                row.clear()
        require(len(pages) == 49152, "missing memory pages")
        if boot:
            check_boot(state, changed)
    return state, io, pages


def memory(pages, start, length):
    result = bytearray()
    while length:
        page, offset = divmod(start, 4096)
        raw = bytes.fromhex(pages[page][8:]) or bytes(4096)
        n = min(length, 4096-offset)
        data = b"".join(raw[j:j+8][::-1] for j in range(0, 4096, 8))
        result.extend(data[offset:offset+n])
        length -= n
        start += n
    return result


def frame(pages, io, seq):
    header = memory(pages, io, 32)
    magic, version, width, height, current, ack, front, checksum = [
        int.from_bytes(header[j:j+4], "little") for j in range(0, 32, 4)]
    require((magic, version, width, height, current) == (0x53484F53, 2, 320, 200, seq),
            "unexpected display header or incomplete frame publication")
    require(front in (0, 1) and ack <= seq, "invalid display bank or acknowledgement")
    packet = memory(pages, io+816+front*256000, 65024)
    require(adler32(packet) == checksum, "indexed frame checksum mismatch")
    palette = [packet[j:j+4] for j in range(64000, 65024, 4)]
    rgba = b"".join(palette[i] for i in packet[:64000])
    digest = sha256(rgba).hexdigest()
    record = Path(__file__).resolve().parents[1]/"measurements.json"
    reference = json.loads(record.read_text())["qemu"]["frames"]
    match = digest == reference[seq-1]["rgbaSha256"] if 1 <= seq <= len(reference) else None
    key_ack = int.from_bytes(memory(pages, io+36, 4), "little")
    keys = json.loads(Path(__file__).with_name("keyboard.json").read_text())["frames"]
    key_match = None
    if 1 <= seq <= len(keys):
        key_match = digest == keys[seq-1]["sha256"] and key_ack == keys[seq-1]["expectedAck"]
    return dict(sequence=seq, ack=ack, keyAck=key_ack, packetAdler32=f"{checksum:08X}",
                rgbaSha256=digest, matchesRecordedRun=match, matchesKeyboardRun=key_match)


def inspect(state, io, pages):
    # Byte layout matches layout.mjs. Ignore the order of writes to different
    # pages but require every pending write to have its commit acknowledgement.
    prefix, sep, log = state.partition("!")
    require(sep and re.fullmatch(r"[0-9A-F]{1062}(?:[0-9A-F]{2})*:(?:[0-9A-F]{2})*", prefix),
            "missing or invalid cached CPU state")
    require(prefix[28:44] == "0"*16, "x0 must be zero")
    require(re.fullmatch(r"(?:#[0-9A-F]{24})*", log), "invalid write log")
    epoch = prefix[10:18]
    for i in range(0, len(log), 25):
        tag = log[i+1:i+6]
        require(pages[int(tag, 16)][:8] == epoch, f"page {tag} pending, recalculate in HOLD")
    # The fast CPU checksum is batch independent. This second digest
    # includes pending writes, peripherals and every cached page generation.
    # Use it only across a HOLD/save/reopen pair at the same boundary.
    machine = sha256(state.encode("ascii"))
    for tag, value in sorted(pages.items()):
        require(re.fullmatch(r"[0-9A-F]{8}(?:[0-9A-F]{8192})?", value), f"bad data on page {tag:X}")
        machine.update(f"#{tag:05X}{value}".encode("ascii"))
    uart = bytes.fromhex(prefix.split(":")[1]).decode("ascii", "replace")
    checksum = adler32(bytes.fromhex(prefix[:892]))
    result = dict(cycles=int(epoch, 16), retired=int(prefix[18:26], 16),
                  pc=prefix[:10], cpuAdler32=f"{checksum:08X}", machineSha256=machine.hexdigest(), uart=uart)
    seq = int(prefix[1045:1053], 16)
    if seq:
        result["frame"] = frame(pages, io, seq)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook", type=Path)
    check = parser.add_mutually_exclusive_group()
    check.add_argument("--check-boot", action="store_true",
                       help="compare the CPU and all memory changes at cycle 128 or 256")
    check.add_argument("--check-frame", action="store_true",
                       help="require a frame matching the recorded input-free run")
    check.add_argument("--check-keys", action="store_true",
                       help="require pixels and a key acknowledgement matching the turn-and-release run")
    parser.add_argument("--compare", type=Path, help="require identical cached machine state in a second saved copy")
    args = parser.parse_args()
    try:
        report = inspect(*load(args.workbook, boot=args.check_boot))
        if args.check_boot:
            report["matchesBoot"] = True
        if args.compare:
            other = inspect(*load(args.compare))
            require(other["machineSha256"] == report["machineSha256"],
                    "cached CPU, peripheral or bank state differs between the two copies")
            report["sameCachedMachine"] = True
    except (ValueError, OSError, KeyError) as exc:
        parser.error(str(exc))
    print(json.dumps(report, indent=2))
    if args.check_frame and not report.get("frame", {}).get("matchesRecordedRun"):
        raise SystemExit("No matching reference frame in this saved workbook.")
    if args.check_keys and not report.get("frame", {}).get("matchesKeyboardRun"):
        raise SystemExit("No matching keyboard frame in this saved workbook.")
