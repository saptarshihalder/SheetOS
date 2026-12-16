"""Optional independent, in-memory workbook test. No saved state is written."""
from hashlib import sha256
from pathlib import Path
import sys

from aspose.cells import Workbook

folder = Path(sys.argv[1] if len(sys.argv) > 1 else "outputs/excel")
boot = Workbook(str(folder / "SheetOS-Boot.xlsx"))
console, timing, clock = (boot.worksheets[i].cells for i in range(3))
# Digests from node excel/check.mjs, including reset and the final held rows.
expected = {
    "ON": "a62a39f7063ac1ea99f1b1e5e4709c6559f436f8623f7628a783a38211618d18",
    "OFF": "3c11166ecc57baa4f0548040ed5b81fd49872d347bc9209223f6d3fe63133507",
}
for mode, digest in expected.items():
    timing.get("B24").put_value(mode)
    boot.calculate_formula()
    states = [clock.get(f"B{row}").value.upper() for row in range(2, 2051)]
    actual = sha256("\n".join(states).encode("ascii")).hexdigest()
    assert digest == actual, (mode, actual, states[-1][:16])
    assert console.get("B7").value == "\nxv6 kernel is booting\n\n"
    assert console.get("E13").value == 4828
    assert console.get("G13").value == "Supervisor"
    assert console.get("B26").value.upper() == "80291000"
    print("ok page fill", mode, actual)

timing.get("B7").put_value(1)
boot.calculate_formula()
assert console.get("E13").value == 9 and console.get("G13").value == "Machine"
timing.get("B7").put_value(2048)
timing.get("B24").put_value("ON")
console.get("B19").put_value("Z")
boot.calculate_formula()
assert console.get("B7").value == "\nZv6 kernel is booting\n\n"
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
