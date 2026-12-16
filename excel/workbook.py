"""Write the Excel package. Everything needed after opening it is in the file."""
from datetime import datetime
import io
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile, ZIP_DEFLATED

import xlsxwriter

model = json.load(sys.stdin)
out = Path(sys.argv[1])
ink, jade, mint, ice = "#142D3A", "#086557", "#82E6BB", "#EDF4F5"
amber, white = "#FFF0BF", "#FFFFFF"
created = datetime(2026, 1, 1)


def formats(book):
    def fmt(bg, fg, size=11, **options):
        style = dict(font_name="Calibri", font_size=size, font_color=fg, bg_color=bg,
                     valign="vcenter", align="left", indent=1)
        return book.add_format({**style, **options})

    return dict(
        title=fmt(ink, white, 21, bold=True),
        strap=fmt(ink, mint, 10, bold=True),
        label=fmt(jade, white, 10, bold=True),
        text=fmt(ice, ink, 11, text_wrap=True),
        note=fmt(white, ink, 11, text_wrap=True),
        screen=fmt("#0A202B", mint, 19, font_name="Consolas", text_wrap=True),
        readout=fmt(ice, ink, 15, bold=True, font_name="Consolas", num_format="#,##0"),
        input=fmt(amber, ink, 14, bold=True, align="center", indent=0),
        raw=fmt(ice, ink, 10, font_name="Consolas"),
        code=fmt(white, ink, 10, font_name="Consolas"),
    )


def setup(sheet, widths):
    sheet.hide_gridlines(2)
    sheet.set_default_row(20)
    sheet.set_tab_color(jade)
    for i, width in enumerate(widths):
        sheet.set_column(i, i, width)
    sheet.set_landscape()
    sheet.fit_to_pages(1, 1)


def panel(sheet, styles, title, strap):
    setup(sheet, [2] + [14] * 8 + [2])
    sheet.merge_range("B2:I3", title, styles["title"])
    sheet.merge_range("B4:I4", strap, styles["strap"])
    sheet.set_tab_color(ink)


def result(sheet, area, formula, style):
    cell = area.split(":")[0]
    if ":" in area:
        sheet.merge_range(area, "", style)
    # No precomputed results. Each named function returns one scalar.
    sheet.write_formula(cell, formula, style, "")


def header(sheet, fields, styles):
    sheet.write_row(0, 0, fields, styles["label"])
    sheet.freeze_panes(1, 1)


def console(sheet, s):
    panel(sheet, s, "SheetOS    /    Kernel console",
          "RV64   •   ONE HART   /   EXCEL 365                                      EARLY BOOT    01")
    sheet.merge_range("B6:I6", "UART OUTPUT     /     recalculated from the kernel image", s["label"])
    result(sheet, "B7:I10", "=rv_console(Clock!B2050)", s["screen"])
    for span, title in [("B12:D12", "NEXT PC   /   HEX"), ("E12:F12", "INSTRUCTIONS"),
                        ("G12:I12", "PRIVILEGE")]:
        sheet.merge_range(span, title, s["label"])
    result(sheet, "B13:D14", "=LEFT(Clock!B2050,8)", s["readout"])
    result(sheet, "E13:F14", "=HEX2DEC(MID(Clock!B2050,9,8))", s["readout"])
    result(sheet, "G13:I14", '=IF(MID(Clock!B2050,705,16)="0000000000000001","Supervisor","Machine")', s["readout"])
    result(sheet, "B15:I16", f'=IFERROR(IF(AND(B13="{model["stop"]}",G13="Supervisor"),'
           '"First page table allocated and cleared. Stopped at kvmmap before creating mappings or starting the shell.",'
           '"Paused before kvmmap. Set Timing B7 to 2048 for the full startup test."),"Check Excel 365 support for LAMBDA and REDUCE.")', s["text"])
    sheet.merge_range("B18:I18", "TRY A CHANGE    /    patch one byte in the kernel data", s["label"])
    sheet.merge_range("B19:C20", "", s["input"])
    sheet.data_validation("B19", {"validate": "text length", "criteria": "==", "value": 1})
    sheet.merge_range("D19:I20", "Type one ASCII letter in the yellow cell. Press F9 and watch the first "
                      "letter above. Clear the cell to restore the original image.", s["text"])
    sheet.merge_range("B22:I23", "Open Timing to measure throughput. Clock shows successive states. "
                      "Use Formulas → Name Manager to inspect the generated instructions.", s["note"])
    for area,title in [("B25:D25","REGISTER A0   /   HEX"),("E25:F25","STATE CHARS"),("G25:I25","MAX INSTR. / ROW")]:
        sheet.merge_range(area,title,s["label"])
    result(sheet,"B26:D27","=RIGHT(CPU!B12,8)",s["readout"])
    result(sheet,"E26:F27","=LEN(Clock!B2050)",s["readout"])
    result(sheet,"G26:I27","=MAX(Clock!E3:E2050)",s["readout"])
    sheet.print_area("A1:J28")


def timing(sheet, s):
    panel(sheet, s, "Timing    /    Formula throughput", "BENCHMARK    02    /    ENTER MEASUREMENTS IN YELLOW")
    for span, title in [("B6:C6", "BLOCKS"), ("D6:F6", "ELAPSED SECONDS"), ("G6:I6", "INSTRUCTIONS / SEC")]:
        sheet.merge_range(span, title, s["label"])
    sheet.merge_range("B7:C8", 2048, s["input"])
    sheet.data_validation("B7", {"validate": "list", "source": ["1","16","64","256","512","1024","1439","1536","2014","2048"]})
    sheet.merge_range("D7:F8", "", s["input"])
    sheet.data_validation("D7", {"validate": "decimal", "criteria": ">", "value": 0})
    result(sheet, "G7:I8", '=IF(AND(D7>0,B11>0),B11/D7,"Untimed")', s["readout"])
    sheet.merge_range("B10:D10", "RETIRED INSTRUCTIONS", s["label"])
    sheet.merge_range("E10:I10", "NEXT PC   /   HEX", s["label"])
    result(sheet, "B11:D12", "=Console!E13", s["readout"])
    result(sheet, "E11:I12", "=Console!B13", s["readout"])
    sheet.merge_range("B14:I14", "MEASUREMENT    /    desktop Excel 365", s["label"])
    for row, text in [
        (15, "1    Close other workbooks. Choose a block budget and let Excel finish. Use 2,048 for a full run."),
        (17, "2    Time F9 until Excel is ready. For short runs, time ten recalculations and divide by ten."),
        (19, "3    Enter the median seconds above. Clear the seconds before changing the batch size."),
        (21, "F9 starts at the ELF entry point and stops at kvmmap or the block budget. This measures the whole "
             "workbook, including lookup, memory and display formulas.")]:
        sheet.merge_range(f"B{row}:I{row+1}", text, s["text" if row in (15,19) else "note"])
    sheet.merge_range("B23:C23", "PAGE FILL", s["label"])
    sheet.merge_range("B24:C25", "ON", s["input"])
    sheet.data_validation("B24", {"validate":"list","source":["ON","OFF"]})
    sheet.merge_range("D23:I25", "ON combines 64 trips around the kernel fill loop into one row. "
                      "OFF executes each store. With 2,048 blocks, both should end at the same PC and "
                      "instruction count. Compare the state sizes on Console.",s["text"])
    sheet.print_area("A1:J26")


def inspect_state(clock, cpu, s):
    setup(clock, [14,52,16,17,17,15])
    header(clock, ["Block", "Packed state", "Next PC", "Retired", "This block","Selector"], s)
    for i in range(2049):
        r = i+2
        style = s["raw" if i%2==0 else "code"]
        clock.write_number(r-1, 0, i, style)
        if not i:
            clock.write_string("B2", model["seed"], style)
        else:
            index = f"F{r}"
            previous = f"B{r-1}"
            # NOW marks the first selector dirty on F9 without supplying any guest data.
            lookup = model["lookup"].replace("_pc",f"C{r-1}")
            trigger = "+0*NOW()" if i==1 else ""
            result(clock, index, f'=IF(A{r}<=VALUE(Timing!$B$7),{lookup},0){trigger}',style)
            dispatch = "=" + model["select"].replace("_index",index).replace("_state",previous)
            result(clock, f"B{r}", dispatch, style)
            result(clock, f"E{r}", f"=D{r}-D{r-1}", style)
        result(clock, f"C{r}", f"=LEFT(B{r},8)", style)
        result(clock, f"D{r}", f"=HEX2DEC(MID(B{r},9,8))", style)
    setup(cpu, [16,27,20,20])
    header(cpu, ["Register", "64-bit value", "High 32", "Low 32"], s)
    labels = [f"x{i}" for i in range(32)] + [
        "mstatus", "mepc", "satp", "medeleg", "mideleg", "mie", "pmpaddr0",
        "pmpcfg0", "menvcfg", "mcounteren", "stimecmp", "mode"]
    assert 17+16*len(labels) == model["tail"]
    for i, name in enumerate(labels):
        r = i+2
        style = s["raw" if i%2==0 else "code"]
        cpu.write(f"A{r}", name, style)
        result(cpu, f"B{r}", f"=MID(Clock!$B$2050,{17+16*i},16)", style)
        result(cpu, f"C{r}", f"=HEX2DEC(LEFT(B{r},8))", style)
        result(cpu, f"D{r}", f"=HEX2DEC(RIGHT(B{r},8))", style)


def memory(blocks, pages, s):
    setup(blocks, [18,16,22,23,13,65])
    header(blocks, ["PC", "PC hex", "Function", "Excel name", "Length", "RV64 instructions"], s)
    for i,b in enumerate(model["blocks"]):
        assert "unsupported" not in b, b
        blocks.write_row(i+1, 0, [b["pc"], f'{b["pc"]:08X}', b["symbol"]+(" • page fill" if b.get("fill") else ""), b["name"], len(b["code"]),
                         " ".join(f"{x:08X}" for x in b["code"])], s["raw" if i%2==0 else "code"])
    setup(pages, [16,54,18,38])
    header(pages, ["Base hex", "4 KiB page • 512 words", "Source", "Unmodified test page"], s)
    test_page, byte = divmod(model["testByte"],4096)
    # Bytes in each 64-bit little-endian word appear in reverse address order.
    pos = 1+2*(byte^7)
    for i in range(model["pageCount"]):
        r = i+2
        style = s["raw" if i%2==0 else "code"]
        pages.write_string(f"A{r}", f"{0x80000000+i*4096:08X}", style)
        data = model["pages"].get(str(i))
        pages.write_string(f"C{r}", "ELF" if data else "Zero fill", style)
        if i==test_page:
            assert data[pos-1:pos+1]=="78"
            pages.write_string(f"D{r}",data,style)
            result(pages, f"B{r}", f'=IF(Console!$B$19="",D{r},REPLACE(D{r},{pos},2,DEC2HEX(CODE(Console!$B$19),2)))',style)
        elif data:
            pages.write_string(f"B{r}",data,style)
        else:
            result(pages, f"B{r}", '=REPT("0",8192)', style)


def build(path):
    with xlsxwriter.Workbook(path) as book:
        book.set_properties({"title": "SheetOS | RV64 early boot", "created": created})
        s = formats(book)
        sheets = [book.add_worksheet(name) for name in ("Console","Timing","Clock","CPU","Blocks","Pages","Source")]
        for name, formula in model["names"].items():
            if book.define_name(name, "="+formula):
                raise ValueError(f"Invalid name {name}")
        console(sheets[0], s)
        timing(sheets[1], s)
        inspect_state(*sheets[2:4],s)
        memory(*sheets[4:6],s)
        source = sheets[-1]
        panel(source,s,"Source    /    Kernel identity","ELF64    •    RISC-V    /    SHA-256")
        source.merge_range("B6:I6",model["sha256"],s["raw"])
        source.merge_range("B8:I9","The packed state starts with the PC and count, followed by 32 registers, "
                           "11 CSRs, privilege, UART bytes and changed RAM words. Each row on Clock runs "
                           "up to 12 instructions, or 704 for a verified page fill, until kvmmap.",s["text"])
        source.merge_range("B11:I11","MIT xv6    /    sys/xv6/LICENSE",s["label"])
        source.merge_range("B12:I33", Path("sys/xv6/LICENSE").read_text(),s["note"])


def check(path):
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    with ZipFile(path) as z:
        assert z.testzip() is None
        assert not any("vba" in n.lower() or "externalLinks" in n or n.endswith(".bin") for n in z.namelist())
        doc = ET.fromstring(z.read("xl/workbook.xml"))
        names = {x.get("name"):x.text for x in doc.iter(ns+"definedName") if x.get("name").startswith("rv_")}
        assert names==model["names"]
        for i in range(1,8):
            xml = ET.fromstring(z.read(f"xl/worksheets/sheet{i}.xml"))
            for c in xml.iter(ns+"c"):
                formula = c.find(ns+"f")
                if formula is not None:
                    assert len(formula.text)<=8192 and not c.findtext(ns+"v")
    print(f"{path}   {len(names)} named formulas   {len(model['blocks'])} blocks")


def probe(path):
    # Keep circular calculation in a separate file. Excel's iteration
    # settings can be inherited by every open workbook in a session.
    package = io.BytesIO()
    with xlsxwriter.Workbook(package) as book:
        book.set_properties({"title": "SheetOS | Clock tests", "created": created})
        s = formats(book)
        speed = book.add_worksheet("Burst")
        latch = book.add_worksheet("Iteration")
        stages = book.add_worksheet("Stages")
        if book.define_name("rv_burst","="+model["burst"]):
            raise ValueError("Invalid name rv_burst")
        panel(speed,s,"RV32I    /    Throughput test","FIXED LOOP   •   9 INSTRUCTIONS   /   4 KiB SRAM")
        for area, text in [("B6:C6","ROUNDS"),("D6:F6","SECONDS"),("G6:I6","INSTRUCTIONS / SEC"),
                           ("B10:C10","WORD 0   /   HEX"),("D10:F10","LOOP INSTRUCTIONS"),("G10:I10","PAGE BYTES")]:
            speed.merge_range(area,text,s["label"])
        speed.merge_range("B7:C8", 0, s["input"])
        speed.data_validation("B7", {"validate":"list","source":["0","1","64","256","1024","4096","16384","32767"]})
        speed.merge_range("D7:F8","",s["input"])
        speed.data_validation("D7", {"validate":"decimal","criteria":">","value":0})
        result(speed,"G7:I8",'=IF(AND(D7>0,D11>0),D11/D7,"Untimed")',s["readout"])
        result(speed,"B11:C12","=LEFT(B30,8)",s["readout"])
        result(speed,"D11:F12",f'=Stages!C1026*{len(model["loop"])}',s["readout"])
        result(speed,"G11:I12","=LEN(B30)/2",s["readout"])
        speed.merge_range("B14:I15","Choose rounds and time F9 until Excel is ready. Enter the median seconds "
                          "from three runs. Set rounds to zero before trying the Iteration tab.",s["text"])
        speed.merge_range("B17:C17","MACHINE WORD",s["label"])
        speed.merge_range("D17:F17","RV32I",s["label"])
        speed.merge_range("G17:I17","WORKLOAD",s["label"])
        for i,(word,ins) in enumerate(model["loop"],18):
            speed.merge_range(f"B{i}:C{i}",word,s["raw"])
            speed.merge_range(f"D{i}:F{i}",ins,s["code"])
        speed.merge_range("G18:I26","Each round loads one 32-bit word, performs three xorshift steps and "
                          "stores the word back. REDUCE implements the fixed jump.\n\nThis specialized loop "
                          "omits dynamic dispatch, traps and paging. Use the boot workbook for kernel timing.",s["text"])
        speed.merge_range("B28:I28","SRAM    /    initial and final page in register hex order",s["label"])
        result(speed,"B29:I29",'="00000001"&REPT("0",8184)',s["raw"])
        result(speed,"B30:I30","=Stages!B1026",s["raw"])
        speed.merge_range("B32:C32","ROUNDS / CELL",s["label"])
        speed.merge_range("B33:C34",32,s["input"])
        speed.data_validation("B33", {"validate":"list","source":["32","64","256","1024","4096","32767"]})
        speed.merge_range("D32:I34","Leave this at 32 for compatibility. Increase it to test fewer, longer "
                          "REDUCE calls. At 32,767 one formula does all the work. Time each setting separately.",s["text"])
        setup(stages,[16,62,18])
        header(stages,["Rounds","SRAM after this stage","Total rounds"],s)
        stages.write_number("A2",0,s["code"])
        result(stages,"B2","=Burst!B29",s["raw"])
        # Recalculate on F9. NOW never supplies guest data or elapsed time.
        result(stages,"C2","=0*NOW()",s["code"])
        for r in range(3,1027):
            result(stages,f"A{r}",f"=MAX(0,MIN(VALUE(Burst!$B$33),VALUE(Burst!$B$7)-C{r-1}))",s["code"])
            result(stages,f"B{r}",f"=IF(A{r}=0,B{r-1},rv_burst(B{r-1},A{r}))",s["raw"])
            result(stages,f"C{r}",f"=C{r-1}+A{r}",s["code"])
        panel(latch,s,"Iteration    /    Save and reopen","OPTIONAL    •    CLOSE OTHER WORKBOOKS FIRST")
        for area, text in [("B6:C6","MODE"),("D6:F6","TARGET"),("G6:I6","COUNTER")]:
            latch.merge_range(area,text,s["label"])
        latch.merge_range("B7:C8","RESET",s["input"])
        latch.data_validation("B7", {"validate":"list","source":["RESET","RUN","HOLD"]})
        latch.merge_range("D7:F8",32767,s["input"])
        latch.data_validation("D7", {"validate":"integer","criteria":"between","minimum":1,"maximum":32767})
        latch.merge_range("G7:I8","",s["readout"])
        latch.write_formula("G7",'=IF(B7="RESET",0,IF(B7="RUN",MIN(D7,G7+1),G7))',s["readout"],0)
        for row, text in [
            (10, "1    Set Burst rounds to zero. In Excel, check that iterative calculation is enabled and "
                 "maximum iterations is 32,767. Note the original settings."),
            (13, "2    Start at RESET. Switch to RUN and record the counter after one calculation. In manual "
                 "mode press F9 once. Switch to HOLD and press F9 again."),
            (16, "3    Save a copy in HOLD. Close Excel, reopen the copy and compare the counter. A zero or "
                 "changed value indicates the latch did not survive."),
            (19, "4    Restore your original calculation settings. This tests one numeric circular cell. The "
                 "boot workbook has no circular references and recomputes from reset.")]:
            latch.merge_range(f"B{row}:I{row+1}",text,s["text"])
    # XlsxWriter does not expose the OOXML iteration settings.
    with ZipFile(package) as src, ZipFile(path,"w",ZIP_DEFLATED) as dst:
        for member in src.infolist():
            data = src.read(member)
            if member.filename=="xl/workbook.xml":
                assert data.count(b"<calcPr ")==1
                data = data.replace(b"<calcPr ", b'<calcPr iterate="1" iterateCount="32767" iterateDelta="0.001" ')
            dst.writestr(member,data)
    with ZipFile(path) as z:
        assert z.testzip() is None
        assert b'iterateCount="32767"' in z.read("xl/workbook.xml")
        assert b'G7+1' in z.read("xl/worksheets/sheet2.xml")
    print(f"{path}   RV32I loop and isolated save/reopen test")


path = out/"SheetOS-Boot.xlsx"
build(path)
check(path)
probe(out/"SheetOS-Probe.xlsx")
