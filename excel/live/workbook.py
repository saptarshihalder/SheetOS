"""Package the live machine in a self-contained Microsoft 365 workbook."""
from datetime import datetime
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from xml.etree import ElementTree as ET
import io
import json
import sys

import xlsxwriter

model = json.load(sys.stdin)
path = Path(sys.argv[1])
pos, io_addr = model["pos"], model["io"]
seed = model["initial"]
state = "Engine!$B$2"
white, ink, jade, light, mint, yellow = "#FFFFFF", "#102E3A", "#096457", "#EDF4F5", "#91E9C8", "#FFF0BF"


def fmt(bg, fg, size=11, **opts):
    base = dict(bg_color=bg, font_color=fg, font_name="Calibri", font_size=size,
                valign="vcenter", align="left", indent=1)
    return book.add_format({**base, **opts})


def setup(sheet, widths):
    sheet.hide_gridlines(2)
    sheet.set_tab_color(jade)
    sheet.set_default_row(20)
    sheet.set_landscape()
    sheet.fit_to_pages(1, 1)
    for i, width in enumerate(widths):
        sheet.set_column(i, i, width)


def block(ws, area, value, style):
    if ":" in area:
        ws.merge_range(area, "", style)
    cell = area.split(":")[0]
    if str(value).startswith("="):
        ws.write_formula(cell, value, style, "")
    else:
        ws.write(cell, value, style)


def field(name, length=8):
    return f'HEX2DEC(MID({state},{pos[name]},{length}))'


def controls(ws):
    setup(ws, [2]+[14]*8+[2])
    ws.set_tab_color(ink)
    ws.set_zoom(90)
    block(ws, "B2:I3", "SheetOS    /    Live console", title)
    kind = "PRIVATE DISK" if model["local"] else "CUSTOM DISK" if model["custom"] else "SYSTEM DISK"
    block(ws, "B4:I4", f"RV64    /    ONE HART          128 MiB RAM     +     64 MiB DISK          {kind}     •     EXCEL 365", strap)
    for span, text in [("B6:C6", "CLOCK"), ("D6:E6", "CYCLES / BATCH"),
                       ("F6:G6", "STOP AT CYCLE"), ("H6:I6", "STATUS")]:
        block(ws, span, text, label)
    block(ws, "B7:C8", "RESET", edit)
    block(ws, "D7:E8", 128, edit)
    block(ws, "F7:G8", 2000000, edit)
    block(ws, "H7:I8", '=IFERROR(IF(B7="RESET","Reset",IF(Engine!B6=FALSE,"Writing pages",'
          'IF(B7="HOLD","Held",IF(F10>F13,"Frame ready",IF(AND(Engine!B7=1,D13<=Engine!B8),'
          '"Shell prompt",IF(B10>=F7,"Cycle limit","Running")))))),"Check Engine")', number)
    ws.data_validation("B7", {"validate": "list", "source": ["RESET", "RUN", "HOLD"]})
    for span, text, expr in [
            ("B", "CYCLES", field("time")), ("D", "RETIRED", field("ret")),
            ("F", "FRAME", field("frame")), ("H", "PC   /   HEX", f"LEFT({state},10)")]:
        end = chr(ord(span)+1)
        block(ws, f"{span}9:{end}9", text, label)
        block(ws, f"{span}10:{end}11", "="+expr, number)
    for span, text in [("B12:C12", "UART COMMAND"), ("D12:E12", "SEND ID"),
                       ("F12:G12", "ACK FRAME"), ("H12:I12", "KEY   /   ± CODE")]:
        block(ws, span, text, label)
    block(ws, "B13:C14", "doom -warp 1 1 -nosound -step" if model["local"] else "ls", edit_text)
    for cell in ("D13:E14", "F13:G14", "H13:I14"):
        block(ws, cell, 0, edit)
    for cell, low, high in [("D7", 1, 4096), ("F7", 1, 4000000000), ("D13", 0, 9999999),
                             ("F13", 0, 9999999), ("H13", -10, 10)]:
        ws.data_validation(cell, {"validate": "integer", "criteria": "between",
                                   "minimum": low, "maximum": high})
    ws.data_validation("B13", {"validate": "length", "criteria": "<=", "value": 96})
    block(ws, "B16:I16", "SERIAL OUTPUT    /    LAST 1,024 BYTES", label)
    block(ws, "B17:I26", f'=IFERROR(RIGHT(lv_output({state}),720),"Check the machine state on Engine.")', terminal)
    block(ws, "B28:I29", "Open alone in Microsoft 365 desktop. Enable iteration and manual calculation. "
          "Press F9 at RESET, then select RUN and press F9. Repeat until the shell prompt appears.", note)
    block(ws, "B30:I31", "At $ enter a command in B13, raise Send ID by one and raise the cycle limit. "
          "Press F9. HOLD preserves the current machine. RESET discards RAM and restores the disk.", note)
    block(ws, "B32:I33", "A completed frame pauses execution. View Screen, then copy Frame to Ack frame to continue. "
          "See Guide for keys, limits and checks. The cycle counter measures guest time.", note)
    block(ws, "B35:C35", "CPU ADLER-32", label)
    block(ws, "D35:E35", "LOG CHARS", label)
    block(ws, "F35:G35", "DISK REQUESTS¹", label)
    block(ws, "H35:I35", "PAGE FILL", label)
    block(ws, "B36:C37", '=IF(OR(H7="Running",H7="Writing pages"),"…",lv_stamp(Engine!B2))', number)
    block(ws, "D36:E37", "=Engine!B9", number)
    block(ws, "F36:G37", "="+field("last"), number)
    block(ws, "H36:I37", "=Guide!B40", number)
    block(ws, "B38:I38", "¹ Virtio used index, modulo 65,536. Compare the CPU checksum at the same cycle and input history.", note)
    ws.print_area("B2:I38")


def engine(ws):
    setup(ws, [25, 52, 5, 17, 26])
    ws.write_row(0, 0, ["Machine", "Value"], label)
    ws.write_row(0, 3, ["Register", "Hexadecimal"], label)
    labels = ["CPU + write log", "Power-on state", "Iteration", "Command bytes", "Pages committed",
              "Prompt flag", "Last send ID", "Log length", "State length", "Privilege", "Bank address",
              "Pixel data", "Frame checksum", "Key sequence", "Last key read", "Image format"]
    for row, name in enumerate(labels, 1):
        ws.write_string(row, 0, name, cell)
    ws.write_string("B3", seed, cell)
    # B4 makes progress numeric even when only strings change. It never
    # supplies guest time. B2 is the only cell allowed to issue a new batch.
    ws.write_formula("B2", '=IF(Control!B7="RESET",B3,IF(Control!B7="RUN",'
                     'lv_advance(B2,MAX(1,MIN(4096,INT(Control!D7)))+0*B4,'
                     'MIN(4000000000,INT(Control!F7)),Control!D13,B5,Control!F13,Control!H13,Guide!B40="ON"),B2))', cell, seed)
    ws.write_formula("B4", '=IF(Control!B7="RESET",0,IF(AND(Control!B7="RUN",'
                     'OR(NOT(B6),AND(HEX2DEC(lv_epoch(B2))<Control!F7,'
                     f'{field("frame")}<=Control!F13,OR(B7=0,B8<Control!D13)))),B4+1,B4))+0*NOW()', cell, 0)
    data = [
        model["encode"], 'lv_ready(lv_log(B2),lv_epoch(B2))', field("prompt", 1), field("command"),
        'LEN(lv_log(B2))', 'LEN(B2)', field("mode", 1), str(io_addr),
        f'IF(AND(B6,{field("frame")}>Control!F13,B17=2),B12+816+256000*lv_load("",B12+24,4),0)',
        'IF(B13,DEC2HEX(lv_load("",B12+28,4),8),"")',
        'IF(B6,lv_load("",B12+32,4),0)', 'IF(B6,lv_load("",B12+36,4),0)',
        'IF(B6,lv_load("",B12+4,4),0)']
    for i, expr in enumerate(data, 5):
        ws.write_formula("B"+str(i), "="+expr, cell, "")
    for i in range(32):
        ws.write_string(i+1, 3, f"x{i}", cell)
        ws.write_formula(i+1, 4, f'=MID($B$2,{pos["regs"]+16*i},16)', cell, "")
    ws.freeze_panes(1, 1)


def banks(ws):
    setup(ws, [14, 43, 43, 17])
    ws.write_row(0, 0, ["Page", "Power-on data", "Generation + current data", "Group dirty"], label)
    ws.freeze_panes(1, 1)
    for i, data in enumerate(model["banks"]):
        r = i+2
        tag = f"#{0x80000+i:05X}"
        ws.write_string(i+1, 0, tag, cell)
        ws.write_string(i+1, 1, data, cell)
        # One hint per MiB. A stale hint can delay a commit, but cannot
        # supply an address, a value, or an acknowledgement.
        group = 2+(i//256)*256
        if r == group:
            ws.write_formula(f"D{r}", f'=IFERROR(FIND("{tag[:4]}",{state}),0)>0', cell, False)
        ws.write_formula(f"C{r}", f'=IF(Control!$B$7="RESET",B{r},IF($D${group},'
                         f'lv_apply(C{r},lv_log({state}),lv_epoch({state}),A{r}),C{r}))', cell, data)


def screen(ws, palette):
    setup(palette, [30, 14, 16, 17])
    palette.write_row(0, 0, ["Scanline in word order", "Index", "RGBA (LE)", "Display color"], label)
    for i in range(256):
        r = i+2
        if i < 200:
            palette.write_formula(f"A{r}", f'=IF(Engine!$B$13,lv_line(Engine!$B$13+{i*320}),"")', cell, "")
        palette.write_number(i+1, 1, i, cell)
        palette.write_formula(f"C{r}", f'=IF(Engine!$B$13,lv_load("",Engine!$B$13+{64000+4*i},4),0)', cell, 0)
        palette.write_formula(f"D{r}", f'=lv_color(C{r})', cell, 0)
    ws.hide_gridlines(2)
    ws.set_zoom(80)
    ws.set_tab_color("#D49A31")
    pixel = book.add_format({"num_format": ";;;", "bg_color": "#000000"})
    ws.set_column_pixels(0, 319, 4)
    ws.set_default_row(3)
    for y in range(200):
        for x in range(320):
            at = 1+2*(x ^ 7)
            ws.write_formula(y, x, f'=IF(Engine!$B$13,INDEX(Palette!$D$2:$D$257,'
                             f'1+HEX2DEC(MID(Palette!$A{y+2},{at},2))),"")', pixel, "")
    for i in range(216):
        color = "#%02X%02X%02X" % tuple(51*c for c in (i//36, i//6 % 6, i % 6))
        fmt_color = book.add_format({"bg_color": color})
        ws.conditional_format("A1:LH200", {"type": "cell", "criteria": "==", "value": i,
                                          "format": fmt_color, "stop_if_true": True})
    ws.set_landscape()
    ws.fit_to_pages(1, 1)
    ws.print_area("A1:LH200")


def guide(ws):
    setup(ws, [2]+[14]*8+[2])
    block(ws, "B2:I3", "Operating the machine", title)
    block(ws, "B4:I4", "ONE ITERATION CAN ADVANCE A BATCH OR FINISH A MEMORY WRITE", strap)
    rows = [
        ("01   Start", "Open the file by itself in desktop Microsoft 365. The workbook requests manual "
         "calculation and 32 iterations. Record Excel's settings before changing them. Press F9 at RESET."),
        ("02   Test", "Set the cycle limit to 128, select RUN, then press F9. Expect 128 retired instructions "
         "and PC 00800082BC. Check for CPU checksum 380417E3. Try HOLD, F9 and reopening a saved copy."),
        ("03   Boot", "Raise the limit to 2,000,000. Use RUN and F9. Increase batch size and iteration count "
         "gradually after testing. Wait for the prompt before sending input. Restore Excel settings when finished."),
        ("04   Console", "Type one ASCII line. A new Send ID injects the command with a newline. Try ls with "
         "a limit of 6,000,000. Increase the limit if a command needs longer. Each new prompt stops the clock."),
        ("05   Frames", "For a guest using the indexed display, wait for Frame ready. Screen maps each pixel "
         "to the closest of 216 colors. The original pixels, palette and checksum live in RAM."),
        ("06   Keys", "At Frame ready, enter a key and set Ack frame to the current frame. Positive presses, "
         "negative releases, zero sends no event. Wait for Engine B15 and B16 to match before another key."),
        ("07   Codes", "1 up, 2 down, 3 left, 4 right, 5 fire, 6 use, 7 enter, 8 escape, 9 Y, 10 N. "
         "Return the key to zero after sending it. Ack only the frame currently shown."),
        ("08   State", "The cycle limit is absolute. HOLD finishes outstanding page writes. Once Engine B6 "
         "is TRUE, save a copy. RESET restores both RAM and the original disk. Clear Send ID, Ack frame and Key before rebooting."),
        ("09   Inspect", "Each Banks row stores 4 KiB. Column B holds the initial page. Column C starts with "
         "the last write cycle. Formulas appear under Name Manager. No host process supplies instructions or frames."),
    ]
    for i, (key, text) in enumerate(rows):
        r = 6+3*i
        block(ws, f"B{r}:C{r+1}", key, label)
        block(ws, f"D{r}:I{r+1}", text, note)
    for i, item in enumerate(("kernel", "disk")):
        block(ws, f"B{34+i}:C{34+i}", item.upper()+" SHA-256", label)
        block(ws, f"D{34+i}:I{34+i}", model[item], cell)
    if model["local"]:
        block(ws, "B37:I38", "Private silent disk. At the first shell prompt, leave the launch command in B13, "
              "set Send ID to 1 and the stop cycle to 52,000,000. Use F9 until Frame ready.", note)
    else:
        block(ws, "B37:I38", "The system disk includes xv6 and Unix utilities. To package another disk, use the "
              "builder in excel/live. See that directory for the test procedure and the limits of this machine.", note)
    block(ws, "B40:C41", "ON", edit)
    ws.data_validation("B40", {"validate": "list", "source": ["ON", "OFF"]})
    block(ws, "D40:I41", "Page fill acceleration. ON lets one batch step cover 704 instructions "
          "when the complete xv6 loop is safe. OFF executes each store individually.", note)
    block(ws, "B43:I43", "TIMING    /    TIME ONE OR MORE F9 CALCULATIONS WITH A STOPWATCH", label)
    for col, name in [("B","START CYCLES"),("D","END CYCLES"),("F","SECONDS"),("H","CYCLES / SEC")]:
        last = chr(ord(col)+1)
        block(ws, f"{col}44:{last}44", name, label)
        value = '=IF(AND(D45>B45,F45>0),ROUND((D45-B45)/F45,1),"")' if col=="H" else 0
        block(ws, f"{col}45:{last}46", value, number if col=="H" else edit)
    block(ws, "B48:I48", "MIT    /    XV6 LICENSE", label)
    for r, line in enumerate(Path("sys/xv6/LICENSE").read_text().splitlines(), 49):
        block(ws, f"B{r}:I{r}", line, cell)
    ws.fit_to_pages(1, 2)
    ws.set_zoom(85)


package = io.BytesIO()
with xlsxwriter.Workbook(package, {"strings_to_urls": False}) as book:
    book.set_properties({"title": "SheetOS / Live RV64 machine", "created": datetime(2026, 1, 1)})
    book.set_calc_mode("manual")
    title = fmt(ink, white, 22, bold=True)
    strap = fmt(ink, mint, 10, bold=True)
    edit = fmt(yellow, ink, 14, bold=True, indent=0, align="center", num_format="#,##0")
    edit_text = fmt(yellow, ink, 11, bold=True, text_wrap=True, num_format="@")
    label = fmt(jade, white, 10, bold=True)
    cell = fmt(light, ink, 10, font_name="Consolas")
    note = fmt(light, ink, 11, text_wrap=True)
    number = fmt(light, ink, 13, bold=True, font_name="Consolas", num_format="#,##0")
    terminal = fmt("#071F29", mint, 11, font_name="Consolas", text_wrap=True, valign="bottom")
    sheets = {name: book.add_worksheet(name) for name in ["Control", "Screen", "Guide", "Engine", "Palette", "Banks"]}
    for name, expr in model["names"].items():
        assert len(expr) <= 8192 and book.define_name(name, "="+expr) == 0
    controls(sheets["Control"])
    guide(sheets["Guide"])
    engine(sheets["Engine"])
    banks(sheets["Banks"])
    screen(sheets["Screen"], sheets["Palette"])

with ZipFile(package) as src, ZipFile(path, "w", ZIP_DEFLATED) as dst:
    for member in src.infolist():
        data = src.read(member)
        if member.filename == "xl/workbook.xml":
            assert data.count(b"<calcPr ") == 1
            data = data.replace(b"<calcPr ", b'<calcPr iterate="1" iterateCount="32" iterateDelta="0.001" ')
        dst.writestr(member, data)

with ZipFile(path) as archive:
    assert archive.testzip() is None
    xml = ET.fromstring(archive.read("xl/workbook.xml"))
    names = {n.get("name"): n.text for n in xml.findall(".//{*}definedName")}
    assert all(names[k] == v for k, v in model["names"].items())
    assert xml.find("{*}calcPr").get("calcMode") == "manual"
    assert not any("vba" in f.lower() or "externalLinks" in f for f in archive.namelist())
    assert archive.read("xl/worksheets/sheet2.xml").count(b"<f>") == 64000
    assert archive.read("xl/worksheets/sheet6.xml").count(b"lv_apply(") == 49152
print(path, len(model["names"]), "named formulas", path.stat().st_size, "bytes")
