"""Write the Excel package. Everything needed after opening it is in the file."""
from datetime import datetime
import io
import json
from pathlib import Path
import sys
import re
import xml.etree.ElementTree as ET
from zipfile import ZipFile, ZIP_DEFLATED

import xlsxwriter

model = json.load(sys.stdin)
out = Path(sys.argv[1])
rows = model["rows"]
last = rows+2
state = f"Clock!$B${last}"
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
          "RV64   •   ONE HART   /   EXCEL 365                                      FIRST PROCESS    01")
    sheet.merge_range("B6:I6", "UART OUTPUT     /     recalculated from the kernel image", s["label"])
    result(sheet, "B7:I10", f"=rv_console({state})", s["screen"])
    for span, title in [("B12:D12", "NEXT PC   /   HEX"), ("E12:F12", "INSTRUCTIONS"),
                        ("G12:I12", "PRIVILEGE")]:
        sheet.merge_range(span, title, s["label"])
    result(sheet, "B13:D14", f"=LEFT({state},8)", s["readout"])
    result(sheet, "E13:F14", f"=HEX2DEC(MID({state},9,8))", s["readout"])
    result(sheet, "G13:I14", f'=IF(MID({state},{model["modeOffset"]},16)="0000000000000001","Supervisor","Machine")', s["readout"])
    result(sheet, "B15:I16", '=IFERROR(IF(DMA!B169=1,'
           '"PID 1 requested the superblock. The first disk read is complete. Open Disk for the result or Memory for the page tables.",'
           f'IF(B13="{model["shortStop"]}","First page table cleared. Switch page fill ON and select 14,592 blocks to continue.",'
           '"Paused at the block budget. Use Timing to change it.")),"Check Disk, DMA and Excel 365 formula support.")', s["text"])
    sheet.merge_range("B18:I18", "TRY A CHANGE    /    patch one byte in the kernel data", s["label"])
    sheet.merge_range("B19:C20", "", s["input"])
    sheet.data_validation("B19", {"validate": "text length", "criteria": "==", "value": 1})
    sheet.merge_range("D19:I20", "Type one ASCII letter in the yellow cell. Press F9 and watch the first "
                      "letter above. Clear the cell to restore the original image.", s["text"])
    sheet.merge_range("B22:I23", "Open Timing to measure throughput. Clock shows successive states. "
                      "Use Formulas → Name Manager to inspect the generated instructions.", s["note"])
    for area,title in [("B25:D25","STACK POINTER   /   HEX"),("E25:F25","STATE CHARS"),("G25:I25","MAX INSTR. / ROW")]:
        sheet.merge_range(area,title,s["label"])
    result(sheet,"B26:D27","=RIGHT(CPU!B4,10)",s["readout"])
    result(sheet,"E26:F27",f"=LEN({state})",s["readout"])
    result(sheet,"G26:I27",f"=MAX(Clock!E3:E{last})",s["readout"])
    sheet.print_area("A1:J28")


def timing(sheet, s):
    panel(sheet, s, "Timing    /    Formula throughput", "BENCHMARK    02    /    ENTER MEASUREMENTS IN YELLOW")
    for span, title in [("B6:C6", "BLOCKS"), ("D6:F6", "ELAPSED SECONDS"), ("G6:I6", "INSTRUCTIONS / SEC")]:
        sheet.merge_range(span, title, s["label"])
    sheet.merge_range("B7:C8", rows, s["input"])
    sheet.data_validation("B7", {"validate": "list", "source": ["1","16","64","256","512","1024","2665","3240","8421","8432","8745","11792","12271","13506","13615","13721","14369",str(rows)]})
    sheet.merge_range("D7:F8", "", s["input"])
    sheet.data_validation("D7", {"validate": "decimal", "criteria": ">", "value": 0})
    result(sheet, "G7:I8", '=IF(AND(D7>0,B11>0),B11/D7,"Untimed")', s["readout"])
    sheet.merge_range("B10:D10", "RETIRED INSTRUCTIONS", s["label"])
    sheet.merge_range("E10:I10", "NEXT PC   /   HEX", s["label"])
    result(sheet, "B11:D12", "=Console!E13", s["readout"])
    result(sheet, "E11:I12", "=Console!B13", s["readout"])
    sheet.merge_range("B14:I14", "MEASUREMENT    /    desktop Excel 365", s["label"])
    for row, text in [
        (15, "1    Close other workbooks. Choose a block budget and let Excel finish. Use 14,592 for a full run."),
        (17, "2    Time F9 until Excel is ready. For short runs, time ten recalculations and divide by ten."),
        (19, "3    Enter the median seconds above. Clear the seconds before changing the batch size."),
        (21, "F9 starts at the ELF entry point and stops at the first disk request or the budget. This measures the whole "
             "workbook, including lookup, memory and display formulas.")]:
        sheet.merge_range(f"B{row}:I{row+1}", text, s["text" if row in (15,19) else "note"])
    sheet.merge_range("B23:C23", "PAGE FILL", s["label"])
    sheet.merge_range("B24:C25", "ON", s["input"])
    sheet.data_validation("B24", {"validate":"list","source":["ON","OFF"]})
    sheet.merge_range("D23:I25", "ON combines 64 trips around the kernel fill loop into one row. "
                      "OFF stops at kvmmap after running each store. Compare 3,240 blocks OFF with "
                      "2,665 ON. Both should retire 4,828 instructions.",s["text"])
    sheet.print_area("A1:J26")


def inspect_state(clock, cpu, s):
    setup(clock, [14,52,16,17,17,15]+[24]*len(model["pipeline"]))
    header(clock, ["Block", "Packed state", "Next PC", "Retired", "This block","Selector",
                   "Fetch request","Fetch L2","Fetch L1","Fetch L0","Fetch writeback",
                   "Data request","Data L2","Data L1","Data L0","Data writeback","Data PA",
                   *["Code bank "+k for k in model["pipeline"] if k>="R"]], s)
    for i in range(rows+1):
        r = i+2
        style = s["raw" if i%2==0 else "code"]
        if i==1:
            # A volatile first selector requests a fresh run on F9.
            result(clock,"A3","=1+0*NOW()",style)
        else:
            clock.write_number(r-1, 0, i, style)
        if not i:
            clock.write_string("B2", model["seed"], style)
        else:
            index = f"F{r}"
            previous = f"B{r-1}"
            lookup = model["lookup"].replace("_pc",f"C{r-1}").replace("_state",previous)
            result(clock, index, f'=IF(A{r}<=VALUE(Timing!$B$7),{lookup},0)',style)
            def bind(match):
                key = match.group()
                if key == "_index":
                    return index
                if key == "_state":
                    return previous
                return key[1]+str(r)
            def formula(expr):
                return "=" + re.sub(r"_(?:index|state|[G-Z])\b",bind,expr)
            for col,expr in model["pipeline"].items():
                result(clock, f"{col}{r}", formula(expr), style)
            dispatch = formula(model["select"])
            result(clock, f"B{r}", dispatch, style)
            result(clock, f"E{r}", f"=D{r}-D{r-1}", style)
        result(clock, f"C{r}", f"=LEFT(B{r},8)", style)
        result(clock, f"D{r}", f"=HEX2DEC(MID(B{r},9,8))", style)
    setup(cpu, [16,27,20,20])
    header(cpu, ["Register", "64-bit value", "High 32", "Low 32"], s)
    labels = [f"x{i}" for i in range(32)] + [
        "mstatus", "mepc", "satp", "medeleg", "mideleg", "mie", "pmpaddr0",
        "pmpcfg0", "menvcfg", "mcounteren", "stimecmp", "stvec", "mode"]
    assert 17+16*len(labels) == model["tail"]
    for i, name in enumerate(labels):
        r = i+2
        style = s["raw" if i%2==0 else "code"]
        cpu.write(f"A{r}", name, style)
        result(cpu, f"B{r}", f"=MID({state},{17+16*i},16)", style)
        result(cpu, f"C{r}", f"=HEX2DEC(LEFT(B{r},8))", style)
        result(cpu, f"D{r}", f"=HEX2DEC(RIGHT(B{r},8))", style)


def memory(blocks, pages, s):
    setup(blocks, [18,16,22,23,13,65,12,12,12])
    header(blocks, ["PC", "PC hex", "Function", "Excel name", "Length", "RV64 instructions","Base reg","Offset","Access"], s)
    for i,b in enumerate(model["blocks"]):
        assert "unsupported" not in b, b
        blocks.write_row(i+1, 0, [b["pc"], f'{b["pc"]:08X}', b["symbol"]+(" • page fill" if b.get("fill") else ""), b["name"], len(b["code"]),
                         " ".join(f"{x:08X}" for x in b["code"]), *b.get("access",[0,0,0])], s["raw" if i%2==0 else "code"])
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


def inspector(sheet, s):
    panel(sheet, s, "Memory    /    Virtual addresses", "SV39   •   LIVE KERNEL PAGE TABLES   /   SUPERVISOR")
    for area, text in [
        ("B6:D6","SATP"), ("E6:F6","PID"), ("G6:I6","PROCESS STATE"),
        ("B10:D10","VIRTUAL ADDRESS   /   HEX"), ("E10:F10","ACCESS"), ("G10:I10","PHYSICAL ADDRESS"),
        ("B15:D15","LEVEL 2   /   1 GiB"), ("E15:F15","LEVEL 1"), ("G15:I15","LEVEL 0   /   4 KiB"),
        ("B23:D23","KERNEL STACK   /   HEX"), ("E23:F23","QUEUE SIZE"), ("G23:I23","VIRTIO STATUS")]:
        sheet.merge_range(area,text,s["label"])
    # Offsets in struct proc for the pinned RV64 ABI. Inspect guest values
    # even before the scheduler has selected the first process.
    mem = f"MID({state},{model['tail']},32767)"
    proc = model["proc"]
    result(sheet,"B7:D8","=CPU!B36",s["readout"])
    result(sheet,"E7:F8",f"=HEX2DEC(rv_load({mem},{proc+48},4))",s["readout"])
    result(sheet,"G7:I8",f'=CHOOSE(1+HEX2DEC(rv_load({mem},{proc+24},4)),"Unused","Used","Sleeping","Runnable","Running","Zombie")',s["readout"])
    sheet.merge_range("B11:D12","3FFFFFD000",s["input"])
    sheet.merge_range("E11:F12","Write",s["input"])
    sheet.data_validation("E11", {"validate":"list","source":["Read","Write","Execute"]})
    result(sheet,"G11:I12",'=IF(B7="0000000000000000","Paging off",IFERROR(LEFT(G16,8),"Blocked"))',s["readout"])
    # A probe never commits a pending Accessed or Dirty bit.
    result(sheet,"B14:I14",f'=rv_request({state},HEX2DEC(B11),IF(E11="Read",2,IF(E11="Write",4,8)))',s["raw"])
    for region,prev,size in [("B16:D17","B14",1073741824),("E16:F17","B16",2097152),("G16:I17","E16",4096)]:
        result(sheet,region,f'=IF(LEFT({prev},1)="@",rv_walk({state},{prev},{size}),{prev})',s["raw"])
    sheet.merge_range("B19:I20","At full boot, try Write to 3FFFFFD000 (first kernel stack) and 3FFFFFC000 (guard page). "
                      "Then try Execute and Write at 80000000 (kernel text). Use up to ten hex digits.",s["text"])
    sheet.merge_range("B21:I22","@ marks the next table. A completed walk starts with the physical address. "
                      "A blocked access gives #N/A at the failing level. This probe never writes to RAM.",s["note"])
    result(sheet,"B24:D25",f"=RIGHT(rv_load({mem},{proc+72},8),10)",s["readout"])
    result(sheet,"E24:F25",f"=HEX2DEC(rv_ioread({mem},268439608))",s["readout"])
    result(sheet,"G24:I25",f"=HEX2DEC(rv_ioread({mem},268439664))",s["readout"])
    sheet.print_area("A1:J26")


def drive(sheet, dma, s):
    panel(sheet, s, "Disk    /    First read", "VIRTIO-BLK   •   QUEUE 0   /   4 KiB READ-ONLY DISK WINDOW")
    for area,label in [
        ("B6:D6","MAGIC   /   FROM GUEST RAM"),("E6:F6","BLOCKS"),("G6:I6","IRQ STATUS"),
        ("B10:D10","BUFFER PA   /   HEX"),("E10:F10","SECTOR"),("G10:I10","BYTES TRANSFERRED"),
        ("B14:D14","USED LENGTH"),("E14:F14","USED INDEX"),("G14:I14","STATUS BYTE")]:
        sheet.merge_range(area,label,s["label"])
    for area,expr in [
        ("B7:D8","DMA!B166"),("E7:F8","DMA!B167"),("G7:I8","DMA!B169"),
        ("B11:D12","DEC2HEX(DMA!B18,8)"),("E11:F12","DMA!B28"),("G11:I12","DMA!B19"),
        ("B15:D16","DMA!B168"),("E15:F16","DMA!B165"),("G15:I16","rv_load(DMA!B163,DMA!B23,1)")]:
        result(sheet,area,f'=IF(DMA!B3,{expr},"Waiting")',s["readout"])
    sheet.merge_range("B18:I18","TRY A CHANGE    /    replace four bytes at disk offset 1024",s["label"])
    sheet.merge_range("B19:D20","",s["input"])
    sheet.data_validation("B19", {"validate":"text length","criteria":"==","value":8})
    sheet.merge_range("E19:I20","Try 89ABCDEF. The magic above should change. Clear the input to restore the original bytes.",s["text"])
    sheet.merge_range("B22:I23","The kernel requested a 1 KiB read. The DMA sheet follows its three descriptors, "
                      "fills the buffer and writes the used ring. The device raises an interrupt.",s["note"])
    sheet.merge_range("B24:I25","The CPU stops before handling that interrupt. The kernel has not checked the "
                      "superblock or loaded /init. The used length includes one status byte.",s["text"])
    sheet.print_area("A1:J26")
    setup(dma,[30,74,54])
    dma.freeze_panes(2,1)
    dma.write("A1","CPU at notification",s["label"])
    dma.write("A2","Disk bytes 0–4095",s["label"])
    result(dma,"B1","="+state,s["raw"])
    dma.write("C1","Original disk page in word order",s["label"])
    dma.write_string("C2",model["disk"],s["raw"])
    result(dma,"B2",'=IF(Disk!B19="",C2,REPLACE(C2,2057,8,DEC2HEX(HEX2DEC(Disk!B19),8)))',s["code"])
    for cell,entry in model["dma"].items():
        style = s["raw" if int(cell[1:])%2==0 else "code"]
        dma.write("A"+cell[1:],entry["label"],style)
        result(dma,cell,"="+entry["formula"],style)


def build(path):
    with xlsxwriter.Workbook(path) as book:
        book.set_properties({"title": "SheetOS | RV64 kernel startup", "created": created})
        s = formats(book)
        sheets = [book.add_worksheet(name) for name in ("Console","Timing","Clock","CPU","Blocks","Pages","Memory","Disk","DMA","Source")]
        for name, formula in model["names"].items():
            if book.define_name(name, "="+formula):
                raise ValueError(f"Invalid name {name}")
        console(sheets[0], s)
        timing(sheets[1], s)
        inspect_state(*sheets[2:4],s)
        memory(*sheets[4:6],s)
        inspector(sheets[6], s)
        drive(sheets[7],sheets[8],s)
        source = sheets[-1]
        panel(source,s,"Source    /    Kernel identity","ELF64    •    RISC-V    /    SHA-256")
        source.merge_range("B6:I6",model["sha256"],s["raw"])
        source.merge_range("B8:I9","The packed state starts with the PC and count, followed by 32 registers, "
                           "12 CSRs, privilege, UART, devices and RAM writes. Each row on Clock runs "
                           "up to 12 instructions, or 704 for a verified page fill, until disk I/O.",s["text"])
        source.merge_range("B11:I11","MIT xv6    /    sys/xv6/LICENSE",s["label"])
        source.merge_range("B12:I33", Path("sys/xv6/LICENSE").read_text(),s["note"])


def check(path):
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    with ZipFile(path) as z:
        assert z.testzip() is None
        assert not any("vba" in n.lower() or "externalLinks" in n or n.endswith(".bin") for n in z.namelist())
        doc = ET.fromstring(z.read("xl/workbook.xml"))
        names = {x.get("name"):x.text for x in doc.iter(ns+"definedName") if not x.get("name").startswith("_xlnm.")}
        assert names==model["names"]
        for i in range(1,11):
            xml = ET.fromstring(z.read(f"xl/worksheets/sheet{i}.xml"))
            for c in xml.iter(ns+"c"):
                formula = c.find(ns+"f")
                if formula is not None:
                    assert not c.findtext(ns+"v")
                    assert formula.text and len(formula.text)<=8192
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
