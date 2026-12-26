"""Independent evaluation of saved names, reset image and page handshakes.

Formualizer 0.18 doesn't import workbook-scoped LAMBDA definitions. Bind
the same expressions in a single LET, in dependency order. Simulate the
worksheet scheduler in memory, leaving all CPU and RAM calculations to
the formula engine. No cells in the source file are ever changed.
"""
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile
import re
import sys
import xml.etree.ElementTree as ET

import formualizer as fz

path = Path(sys.argv[1] if len(sys.argv) > 1 else "outputs/excel/SheetOS-Live.xlsx")
with ZipFile(path) as source:
    book = ET.fromstring(source.read("xl/workbook.xml"))
    names = {node.get("name"): node.text.replace("_xlfn.", "").replace("_xlpm.", "")
             for node in book.findall(".//{*}definedName")}
    strings = [node.find("{*}t").text for node in
               ET.fromstring(source.read("xl/sharedStrings.xml")).findall("{*}si")]
    engine = ET.fromstring(source.read("xl/worksheets/sheet4.xml"))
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
w.set_value("Control", 13, 2, "ls")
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
signatures = [
    "6ccb4f67bf91afec72b3e9087fdb7ae14e0da9044bafc8b1c11e747ab22f64d8",
    "1cbb9048b2d731d3b3f072afe7c56b6cdfd011d6e4e53e38d167f99612cb1111",
]
state = evaluate(clock)
assert state == seed
w.set_value("Engine", 2, 2, state)
encoded = evaluate(formula("B5"))
assert encoded == "6C730A", encoded
w.set_value("Engine", 5, 2, encoded)
w.set_value("Control", 7, 2, "RUN")
for digest, stamp in zip(signatures, ("380417E3", "813617C6")):
    state = evaluate(clock)
    actual = sha256(state.upper().encode("ascii")).hexdigest()
    assert actual == digest, (actual, state[:32])
    w.set_value("Engine", 2, 2, state)
    assert evaluate("lv_stamp(B2)") == stamp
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
        w.set_value("Banks", row, 3, page)
        assert evaluate(page_formulas[row], "Banks") == page
    assert evaluate(formula("B6"))
    w.set_value("Control", 7, 2, "HOLD")
    assert evaluate(clock) == state
    w.set_value("Control", 7, 2, "RUN")
    print("ok", int(state[10:18], 16), "cycles", actual, flush=True)
assert evaluate('lv_output(lv_prefix(B2)&"2420!")') == "$ "
print("ok serial output")
