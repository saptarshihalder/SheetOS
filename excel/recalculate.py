"""Optional independent, in-memory workbook test. No saved state is written."""
from hashlib import sha256
from pathlib import Path
import json
import sys

from aspose.cells import Workbook

folder = Path(sys.argv[1] if len(sys.argv) > 1 else "outputs/excel")
boot = Workbook(str(folder / "SheetOS-Boot.xlsx"))
console, timing, clock = (boot.worksheets[i].cells for i in range(3))
memory, disk, dma = (boot.worksheets[i].cells for i in range(6,9))
# The interpreter and the independent engine must agree on every state.
expected = json.loads(Path(__file__).with_name("trace.json").read_text())
for mode, digest in expected["clockSha256"].items():
    timing.get("B24").put_value(mode)
    boot.calculate_formula()
    trace = sha256()
    for row in range(2, expected["rows"]+3):
        state = clock.get(f"B{row}").value
        assert isinstance(state, str) and len(state)>=753, (mode, row, str(state)[:16])
        if row>2:
            trace.update(b"\n")
        trace.update(state.upper().encode("ascii"))
    assert digest == trace.hexdigest(), (mode, trace.hexdigest())
    assert console.get("B7").value == "\nxv6 kernel is booting\n\n"
    assert console.get("G13").value == "Supervisor"
    if mode=="ON":
        assert console.get("E13").value == 32303
        assert console.get("B13").value.upper() == "8000B45C"
        assert console.get("B26").value.upper() == "3FFFFFDEC0"
        for cell, value in {"B7":"8000000000080291","E7":1,"G7":"RUNNING",
                            "B24":"3FFFFFD000","G11":"80297000","E24":8,"G24":15}.items():
            actual = str(memory.get(cell).value).upper() if isinstance(value,str) else memory.get(cell).value
            assert actual == value, (cell, actual, value)
        transferred = dma.get("B164").value.upper().encode("ascii")
        assert sha256(transferred).hexdigest() == expected["dmaSha256"]
        for cell, value in {"B7":"10203040","E7":65536,"G7":1,"B11":"80203100","E11":2,
                            "G11":1024,"B15":1025,"E15":1,"G15":"00"}.items():
            assert disk.get(cell).value == value, (cell,disk.get(cell).value,value)
        print("ok first virtio read and completion")
        disk.get("B19").put_value("89ABCDEF")
        memory.get("B11").put_value("3FFFFFC000")
        boot.calculate_formula()
        assert disk.get("B7").value.upper() == "89ABCDEF"
        assert memory.get("G11").value == "Blocked"
        print("ok altered disk and kernel stack guard")
    else:
        assert disk.get("B7").value == "Waiting"
        assert console.get("E13").value == 4828
        assert console.get("B13").value.upper() == "80001D10"
    print("ok page fill",mode,trace.hexdigest())

timing.get("B7").put_value(1)
boot.calculate_formula()
assert console.get("E13").value == 9 and console.get("G13").value == "Machine"
timing.get("B7").put_value(2665)
timing.get("B24").put_value("ON")
console.get("B19").put_value("Z")
boot.calculate_formula()
assert console.get("B7").value == "\nZv6 kernel is booting\n\n"
assert console.get("E13").value == 4828
print("ok block budget and ROM patch")

probe = Workbook(str(folder / "SheetOS-Probe.xlsx"))
burst = probe.worksheets[0].cells
for rounds, word in [(1,"00042021"), (256,"54EDA13C"), (32767,"A89E4C68")]:
    burst.get("B7").put_value(rounds)
    probe.calculate_formula()
    assert burst.get("B11").value.upper() == word
    assert burst.get("D11").value == rounds*9
    assert burst.get("G11").value == 4096
    print("ok burst", rounds, word)
