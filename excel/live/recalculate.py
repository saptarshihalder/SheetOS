"""Independent evaluation of saved names, reset image and page handshakes.

Formualizer 0.18 doesn't import workbook-scoped LAMBDA definitions. Bind
the same expressions in a single LET, in dependency order. Simulate the
worksheet scheduler in memory, leaving all CPU and RAM calculations to
the formula engine. No cells in the source file are ever changed.
"""
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile
from zlib import adler32
import json
import re
import sys
import xml.etree.ElementTree as ET

import formualizer as fz

sys.dont_write_bytecode = True
import audit

path = Path(sys.argv[1] if len(sys.argv) > 1 else "outputs/excel/SheetOS-Live.xlsx")
with ZipFile(path) as source:
    book = ET.fromstring(source.read("xl/workbook.xml"))
    names = {node.get("name"): node.text.replace("_xlfn.", "").replace("_xlpm.", "")
             for node in book.findall(".//{*}definedName")}
    strings = [node.find("{*}t").text for node in
               ET.fromstring(source.read("xl/sharedStrings.xml")).findall("{*}si")]
    engine = ET.fromstring(source.read("xl/worksheets/sheet4.xml"))
    control = ET.fromstring(source.read("xl/worksheets/sheet1.xml"))
    command = audit.cell_value(control.find('.//{*}c[@r="B13"]'), strings)
    assert command in ("ls", "doom -warp 1 1 -nosound -step")
    seed = strings[int(engine.find('.//{*}c[@r="B3"]/{*}v').text)]
    assert engine.find('.//{*}c[@r="B2"]/{*}v').text == seed
    def formula(cell):
        text = engine.find(f'.//{{*}}c[@r="{cell}"]/{{*}}f').text
        return text.replace("_xlfn.", "").replace("_xlpm.", "")

    clock = formula("B2")
    initial, page_formulas, hints = [], {}, {}
    with source.open("xl/worksheets/sheet6.xml") as xml:
        for event, row in ET.iterparse(xml):
            if not row.tag.endswith("}row") or row.get("r") == "1":
                continue
            tag, data, current = row.findall("{*}c")[:3]
            assert strings[int(tag.find("{*}v").text)] == f"#{0x80000+len(initial):05X}"
            page = strings[int(data.find("{*}v").text)]
            assert page == current.find("{*}v").text and page.startswith("00000000")
            r = int(row.get("r"))
            page_formulas[r] = current.find("{*}f").text
            if len(row.findall("{*}c")) > 3:
                hints[r] = row.findall("{*}c")[3].find("{*}f").text
            initial.append([strings[int(tag.find("{*}v").text)], page, page])
            row.clear()
    assert len(initial) == 49152


def expression(body):
    seen, rows = set(), []

    def dependencies(code):
        for name in re.findall(r"(?:lv|rv)_\w+\b", code):
            if name not in seen:
                seen.add(name)
                dependencies(names[name])
                rows.extend([name, names[name]])

    dependencies(body)
    return "=LET("+",".join(rows+[body])+")" if rows else "="+body


w = fz.Workbook()
w.add_sheet("Engine")
w.add_sheet("Banks")
w.add_sheet("Control")
w.add_sheet("Guide")
w.set_values("Banks", 2, 1, initial)
w.set_value("Guide", 40, 2, "ON")
w.set_value("Control", 7, 2, "RESET")
w.set_value("Control", 7, 4, 128)
w.set_value("Control", 7, 6, 2000000)
w.set_value("Control", 13, 2, command)
for col in (4, 6, 8):
    w.set_value("Control", 13, col, 0)
w.set_value("Engine", 3, 2, seed)
w.set_value("Engine", 4, 2, 0)


def evaluate(body, sheet="Engine"):
    # Keep the previous values visible while calculating a new latch value.
    w.set_formula(sheet, 1, 10, expression(body))
    value = w.evaluate_cell(sheet, 1, 10)
    if isinstance(value, dict):
        raise ValueError((body, value))
    return value


# Two 128-cycle batches exercise a read after a real stack-page write.
checks = json.loads(Path(__file__).with_name("boot.json").read_text())
changed = {}
state = evaluate(clock)
assert state == seed
w.set_value("Engine", 2, 2, state)
encoded = evaluate(formula("B5"))
assert encoded == command.encode("ascii").hex().upper()+"0A", encoded
w.set_value("Engine", 5, 2, encoded)
w.set_value("Control", 7, 2, "RUN")
for cycle, expected in checks.items():
    w.set_value("Control", 7, 6, int(cycle))
    state = evaluate(clock)
    actual = sha256(state.upper().encode("ascii")).hexdigest()
    assert actual == expected["stateSha256"], (actual, state[:32])
    w.set_value("Engine", 2, 2, state)
    assert evaluate("lv_stamp(B2)") == expected["cpuAdler32"]
    writes = state.split("!")[1]
    pages = sorted(set(writes[i+1:i+6] for i in range(0, len(writes), 25)), reverse=True)
    for tag in pages:
        assert not evaluate(formula("B6"))
        assert evaluate(clock) == state
        row = 2+int(tag, 16)-0x80000
        group = 2 + (row-2)//256*256
        dirty = evaluate(hints[group], "Banks")
        assert dirty
        w.set_value("Banks", group, 4, dirty)
        page = evaluate(page_formulas[row], "Banks")
        assert len(page) == 8200
        changed["#"+tag.upper()] = page.upper()
        w.set_value("Banks", row, 3, page)
        assert evaluate(page_formulas[row], "Banks") == page
    assert evaluate(formula("B6"))
    audit.check_boot(state.upper(), changed)
    try:
        audit.check_boot(state.upper(), {**changed, "#80000": "00000001"})
    except ValueError as error:
        assert "memory writes" in str(error)
    else:
        raise AssertionError("accepted an unexpected memory write")
    w.set_value("Control", 7, 2, "HOLD")
    assert evaluate(clock) == state
    w.set_value("Control", 7, 2, "RUN")
    print("ok", int(state[10:18], 16), "cycles", actual, flush=True)
assert evaluate('lv_output(lv_prefix(B2)&"2420!")') == "$ "
print("ok serial output")

# Exercise the actual display references, including the boundary between
# words and both ends of the framebuffer. Test data stays in this process.
with ZipFile(path) as source:
    palette = ET.fromstring(source.read("xl/worksheets/sheet5.xml"))
    display = ET.fromstring(source.read("xl/worksheets/sheet2.xml"))
    assert len(display.findall(".//{*}cfRule")) == 216


def cell_code(sheet, address):
    return sheet.find(f'.//{{*}}c[@r="{address}"]/{{*}}f').text


w.add_sheet("Palette")
w.add_sheet("Screen")
start = 0x81000000
w.set_value("Engine", 13, 2, start)
data = bytearray(65536)
for i in range(64000):
    data[i] = i % 256
for i in range(256):
    data[64000+i*4:64004+i*4] = bytes((i, 255-i, i//2, 255))
for offset in range(0, len(data), 4096):
    raw = b"".join(data[j:j+8][::-1] for j in range(offset, offset+4096, 8))
    w.set_value("Banks", 2 + (start+offset-0x80000000)//4096, 3, "00000001"+raw.hex().upper())
for y in (0, 199):
    line = evaluate(cell_code(palette, f"A{y+2}"), "Palette")
    assert len(line) == 640
    w.set_value("Palette", y+2, 1, line)
    for col, x in (("A", 0), ("H", 7), ("I", 8), ("LH", 319)):
        i = data[y*320+x]
        color = evaluate(cell_code(palette, f"C{i+2}"), "Palette")
        w.set_value("Palette", i+2, 3, color)
        cube = evaluate(cell_code(palette, f"D{i+2}"), "Palette")
        assert cube == 36*round(i/51)+6*round((255-i)/51)+round((i//2)/51)
        w.set_value("Palette", i+2, 4, cube)
        assert evaluate(cell_code(display, f"{col}{y+1}"), "Screen") == cube
print("ok indexed scanout, palette lookup and screen references")

# Independently check the read-only audit on a non-page-aligned packet.
# Change one palette byte and require checksum rejection.
def test_readback():
    seed, _, pages = audit.load(path)
    assert audit.inspect(seed, 0, pages)["cycles"] == 0
    io = start+16
    palette = data[64000:65024]
    pixels = data[:64000]
    header = (0x53484F53, 2, 320, 200, 1, 0, 1, adler32(data[:65024]))
    memory = bytearray(80*4096)
    memory[16:48] = b"".join(v.to_bytes(4, "little") for v in header)
    offset = 16+816+256000
    memory[offset:offset+65024] = data[:65024]

    def install():
        for j in range(0, len(memory), 4096):
            raw = b"".join(memory[k:k+8][::-1] for k in range(j, j+4096, 8))
            pages[(start+j)//4096] = "00000001"+raw.hex().upper()

    install()
    rgba = b"".join(palette[i*4:i*4+4] for i in pixels)
    assert audit.frame(pages, io, 1)["rgbaSha256"] == sha256(rgba).hexdigest()
    memory[offset+64000] ^= 1
    install()
    try:
        audit.frame(pages, io, 1)
    except ValueError as error:
        assert "checksum" in str(error)
    else:
        raise AssertionError("accepted corrupt palette")


test_readback()
print("ok saved-state audit and damaged palette detection")
