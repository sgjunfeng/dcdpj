from __future__ import annotations

import json
from datetime import date
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION_START
from docx.enum.table import WD_ALIGN_VERTICAL, WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK, WD_LINE_SPACING
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


ROOT = Path(r"C:\dcdpj")
APP = ROOT / "accreditation-system"
ASSETS = ROOT / "manual_assets"
OUTPUT = ROOT / "专业认证智能评价与证据分析平台使用说明书.docx"
DB_PATH = APP / "data" / "db.json"

BLUE = "1677D2"
BLUE_DARK = "17466F"
BLUE_LIGHT = "EAF4FF"
BLUE_GRAY = "E8EEF5"
INK = "172536"
MUTED = "66758A"
LINE = "D9E3EE"
PALE = "F5F8FB"
GREEN = "14835F"
GREEN_LIGHT = "E8F6F0"
AMBER = "A86300"
AMBER_LIGHT = "FFF3DC"
RED = "C33E39"
RED_LIGHT = "FFEDED"
WHITE = "FFFFFF"

CONTENT_DXA = 9360
TABLE_INDENT_DXA = 120


def rgb(hex_value: str) -> RGBColor:
    return RGBColor.from_string(hex_value)


def set_run_font(run, size=None, bold=None, color=INK, name="Calibri", east_asia="Microsoft YaHei"):
    run.font.name = name
    run._element.get_or_add_rPr().rFonts.set(qn("w:ascii"), name)
    run._element.get_or_add_rPr().rFonts.set(qn("w:hAnsi"), name)
    run._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), east_asia)
    if size is not None:
        run.font.size = Pt(size)
    if bold is not None:
        run.bold = bold
    if color:
        run.font.color.rgb = rgb(color)


def set_cell_shading(cell, fill: str):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_margins(cell, top=90, start=120, bottom=90, end=120):
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for tag, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = tc_mar.find(qn(f"w:{tag}"))
        if node is None:
            node = OxmlElement(f"w:{tag}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_table_borders(table, color=LINE, size=6):
    tbl_pr = table._tbl.tblPr
    borders = tbl_pr.find(qn("w:tblBorders"))
    if borders is None:
        borders = OxmlElement("w:tblBorders")
        tbl_pr.append(borders)
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        tag = borders.find(qn(f"w:{edge}"))
        if tag is None:
            tag = OxmlElement(f"w:{edge}")
            borders.append(tag)
        tag.set(qn("w:val"), "single")
        tag.set(qn("w:sz"), str(size))
        tag.set(qn("w:color"), color)


def set_repeat_table_header(row):
    tr_pr = row._tr.get_or_add_trPr()
    header = OxmlElement("w:tblHeader")
    header.set(qn("w:val"), "true")
    tr_pr.append(header)


def set_row_cant_split(row):
    tr_pr = row._tr.get_or_add_trPr()
    cant_split = OxmlElement("w:cantSplit")
    cant_split.set(qn("w:val"), "true")
    tr_pr.append(cant_split)


def set_table_geometry(table, widths):
    if sum(widths) != CONTENT_DXA:
        raise ValueError(f"Table widths must total {CONTENT_DXA}: {widths}")
    table.alignment = WD_TABLE_ALIGNMENT.LEFT
    table.autofit = False
    tbl_pr = table._tbl.tblPr
    tbl_w = tbl_pr.find(qn("w:tblW"))
    if tbl_w is None:
        tbl_w = OxmlElement("w:tblW")
        tbl_pr.append(tbl_w)
    tbl_w.set(qn("w:w"), str(CONTENT_DXA))
    tbl_w.set(qn("w:type"), "dxa")
    tbl_ind = tbl_pr.find(qn("w:tblInd"))
    if tbl_ind is None:
        tbl_ind = OxmlElement("w:tblInd")
        tbl_pr.append(tbl_ind)
    tbl_ind.set(qn("w:w"), str(TABLE_INDENT_DXA))
    tbl_ind.set(qn("w:type"), "dxa")
    grid = table._tbl.tblGrid
    for child in list(grid):
        grid.remove(child)
    for width in widths:
        col = OxmlElement("w:gridCol")
        col.set(qn("w:w"), str(width))
        grid.append(col)
    for row in table.rows:
        for index, cell in enumerate(row.cells):
            tc_pr = cell._tc.get_or_add_tcPr()
            tc_w = tc_pr.find(qn("w:tcW"))
            if tc_w is None:
                tc_w = OxmlElement("w:tcW")
                tc_pr.append(tc_w)
            tc_w.set(qn("w:w"), str(widths[index]))
            tc_w.set(qn("w:type"), "dxa")
            cell.width = Inches(widths[index] / 1440)
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            set_cell_margins(cell)


def set_paragraph_spacing(paragraph, before=0, after=6, line=1.25):
    fmt = paragraph.paragraph_format
    fmt.space_before = Pt(before)
    fmt.space_after = Pt(after)
    fmt.line_spacing = line


def style_document(doc: Document):
    section = doc.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(0.82)
    section.bottom_margin = Inches(0.78)
    section.left_margin = Inches(1)
    section.right_margin = Inches(1)
    section.header_distance = Inches(0.42)
    section.footer_distance = Inches(0.42)
    section.different_first_page_header_footer = True

    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    normal.font.size = Pt(10.5)
    normal.font.color.rgb = rgb(INK)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.25

    heading_specs = {
        "Heading 1": (16, BLUE_DARK, 18, 10),
        "Heading 2": (13, BLUE, 14, 7),
        "Heading 3": (11.5, BLUE_DARK, 10, 5),
    }
    for style_name, (size, color, before, after) in heading_specs.items():
        style = doc.styles[style_name]
        style.font.name = "Calibri"
        style._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
        style.font.size = Pt(size)
        style.font.bold = True
        style.font.color.rgb = rgb(color)
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.keep_with_next = True
        style.paragraph_format.line_spacing = 1.1

    for style_name in ("List Bullet", "List Number"):
        style = doc.styles[style_name]
        style.font.name = "Calibri"
        style._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
        style.font.size = Pt(10.5)
        style.paragraph_format.left_indent = Inches(0.375)
        style.paragraph_format.first_line_indent = Inches(-0.188)
        style.paragraph_format.space_after = Pt(4)
        style.paragraph_format.line_spacing = 1.25

    caption = doc.styles["Caption"]
    caption.font.name = "Calibri"
    caption._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    caption.font.size = Pt(9)
    caption.font.color.rgb = rgb(MUTED)
    caption.font.italic = False
    caption.paragraph_format.alignment = WD_ALIGN_PARAGRAPH.CENTER
    caption.paragraph_format.space_before = Pt(4)
    caption.paragraph_format.space_after = Pt(8)


def add_page_number(paragraph):
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = paragraph.add_run("第 ")
    set_run_font(run, size=9, color=MUTED)
    begin = OxmlElement("w:fldChar")
    begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = " PAGE "
    separate = OxmlElement("w:fldChar")
    separate.set(qn("w:fldCharType"), "separate")
    text_run = OxmlElement("w:r")
    text = OxmlElement("w:t")
    text.text = "1"
    text_run.append(text)
    end = OxmlElement("w:fldChar")
    end.set(qn("w:fldCharType"), "end")
    run._r.extend([begin, instr, separate, text_run, end])
    tail = paragraph.add_run(" 页")
    set_run_font(tail, size=9, color=MUTED)


def add_running_furniture(doc):
    section = doc.sections[0]
    header = section.header
    p = header.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.space_after = Pt(0)
    run = p.add_run("专业认证智能评价与证据分析平台  |  使用说明书")
    set_run_font(run, size=8.5, color=MUTED)
    add_page_number(section.footer.paragraphs[0])
    section.first_page_header.paragraphs[0].text = ""
    section.first_page_footer.paragraphs[0].text = ""


def add_paragraph(doc, text="", bold_prefix=None, color=INK, size=10.5, after=6, align=None):
    p = doc.add_paragraph()
    if align is not None:
        p.alignment = align
    set_paragraph_spacing(p, after=after)
    if bold_prefix and text.startswith(bold_prefix):
        first = p.add_run(bold_prefix)
        set_run_font(first, size=size, bold=True, color=color)
        rest = p.add_run(text[len(bold_prefix):])
        set_run_font(rest, size=size, color=color)
    else:
        run = p.add_run(text)
        set_run_font(run, size=size, color=color)
    return p


def add_bullets(doc, items):
    for item in items:
        p = doc.add_paragraph(style="List Bullet")
        run = p.add_run(item)
        set_run_font(run, size=10.5)


def add_steps(doc, items):
    for index, item in enumerate(items, start=1):
        p = doc.add_paragraph()
        p.paragraph_format.left_indent = Inches(0.28)
        p.paragraph_format.first_line_indent = Inches(-0.28)
        set_paragraph_spacing(p, after=4, line=1.25)
        number = p.add_run(f"{index}. ")
        set_run_font(number, size=10.5, bold=True, color=BLUE_DARK)
        run = p.add_run(item)
        set_run_font(run, size=10.5)


def add_callout(doc, label, text, tone="blue"):
    colors = {
        "blue": (BLUE_LIGHT, BLUE_DARK),
        "green": (GREEN_LIGHT, GREEN),
        "amber": (AMBER_LIGHT, AMBER),
        "red": (RED_LIGHT, RED),
    }
    fill, accent = colors[tone]
    table = doc.add_table(rows=1, cols=1)
    set_repeat_table_header(table.rows[0])
    set_table_geometry(table, [CONTENT_DXA])
    set_table_borders(table, color=accent, size=8)
    cell = table.cell(0, 0)
    set_cell_shading(cell, fill)
    p = cell.paragraphs[0]
    set_paragraph_spacing(p, after=0, line=1.2)
    r1 = p.add_run(f"{label}  ")
    set_run_font(r1, size=10, bold=True, color=accent)
    r2 = p.add_run(text)
    set_run_font(r2, size=10, color=INK)
    doc.add_paragraph().paragraph_format.space_after = Pt(0)
    return table


def add_table(doc, headers, rows, widths, font_size=9.3):
    table = doc.add_table(rows=1, cols=len(headers))
    set_table_geometry(table, widths)
    set_table_borders(table)
    set_repeat_table_header(table.rows[0])
    set_row_cant_split(table.rows[0])
    for index, header in enumerate(headers):
        cell = table.rows[0].cells[index]
        set_cell_shading(cell, BLUE_GRAY)
        p = cell.paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        set_paragraph_spacing(p, after=0, line=1.1)
        run = p.add_run(str(header))
        set_run_font(run, size=9.2, bold=True, color=BLUE_DARK)
    for row in rows:
        cells = table.add_row().cells
        set_row_cant_split(table.rows[-1])
        for index, value in enumerate(row):
            cell = cells[index]
            p = cell.paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER if index == 0 and len(headers) > 2 else WD_ALIGN_PARAGRAPH.LEFT
            set_paragraph_spacing(p, after=0, line=1.15)
            run = p.add_run(str(value))
            set_run_font(run, size=font_size, color=INK)
    set_table_geometry(table, widths)
    doc.add_paragraph().paragraph_format.space_after = Pt(0)
    return table


def add_code(doc, text):
    table = doc.add_table(rows=1, cols=1)
    set_repeat_table_header(table.rows[0])
    set_table_geometry(table, [CONTENT_DXA])
    set_table_borders(table, color=LINE, size=5)
    cell = table.cell(0, 0)
    set_cell_shading(cell, PALE)
    p = cell.paragraphs[0]
    set_paragraph_spacing(p, after=0, line=1.15)
    run = p.add_run(text)
    set_run_font(run, name="Consolas", east_asia="Microsoft YaHei", size=9.2, color=BLUE_DARK)
    doc.add_paragraph().paragraph_format.space_after = Pt(0)


def add_figure(doc, file_name, caption_text, figure_no):
    path = ASSETS / file_name
    if not path.exists():
        raise FileNotFoundError(path)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(2)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.keep_with_next = True
    run = p.add_run()
    inline = run.add_picture(str(path), width=Inches(6.25))
    inline._inline.docPr.set("descr", caption_text)
    cap = doc.add_paragraph(style="Caption")
    cap.add_run(f"图 {figure_no}  {caption_text}")


def chapter(doc, title, intro=None):
    doc.add_heading(title, level=1)
    if intro:
        add_paragraph(doc, intro, color=MUTED, size=10.3, after=9)


def add_cover(doc, major_name, plan_name):
    for _ in range(4):
        doc.add_paragraph()
    kicker = doc.add_paragraph()
    kicker.alignment = WD_ALIGN_PARAGRAPH.CENTER
    kicker.paragraph_format.space_after = Pt(16)
    r = kicker.add_run("使用说明书  |  V1.0")
    set_run_font(r, size=11, bold=True, color=BLUE)

    title = doc.add_paragraph()
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    title.paragraph_format.space_after = Pt(12)
    title.paragraph_format.line_spacing = 1.1
    r = title.add_run("专业认证智能评价与\n证据分析平台")
    set_run_font(r, size=29, bold=True, color=BLUE_DARK)

    subtitle = doc.add_paragraph()
    subtitle.alignment = WD_ALIGN_PARAGRAPH.CENTER
    subtitle.paragraph_format.space_after = Pt(44)
    r = subtitle.add_run(f"{major_name} · {plan_name}")
    set_run_font(r, size=13, color=MUTED)

    add_callout(
        doc,
        "平台定位",
        "面向培养方案版本管理、课程目标达成评价、毕业要求计算、证据材料追溯和持续改进的专业认证工作平台。",
        "blue",
    )
    for _ in range(3):
        doc.add_paragraph()
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_after = Pt(4)
    r = p.add_run("陕西理工大学")
    set_run_font(r, size=12, bold=True, color=BLUE_DARK)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run("2026年7月")
    set_run_font(r, size=10.5, color=MUTED)


def main():
    db = json.loads(DB_PATH.read_text(encoding="utf-8"))
    focus_major = next(item for item in db["majors"] if item["id"] == db["meta"]["focusMajorId"])
    focus_plan = next(item for item in db["planVersions"] if item["id"] == db["meta"]["focusPlanVersionId"])
    reqs = [item for item in db["requirements"] if item.get("participatesInAttainment", True) and str(item["code"]) != "0"]
    req_ids = {item["id"] for item in reqs}
    indicators = [item for item in db["indicators"] if item["requirementId"] in req_ids and item.get("participatesInAttainment", True)]
    support_links = [
        item for item in db["supportMatrix"]
        if item.get("participatesInAttainment", True)
        and str(item.get("indicatorCode")) != "0"
        and next((c for c in db["courses"] if c["id"] == item["courseId"]), {}).get("requirementType") != "选修课"
    ]
    support_course_ids = {item["courseId"] for item in support_links}
    selected_evaluation_links = [item for item in db.get("evaluationMatrix", []) if item.get("selected")]
    evidence_count = len(db.get("evidence", []))
    syllabus_count = sum(1 for item in db.get("evidence", []) if item.get("materialType") == "课程大纲")
    attainment_count = len(db.get("attainmentRecords", []))
    archive_required = sum(1 for item in db.get("courses", []) if item.get("archiveRequired"))

    doc = Document()
    style_document(doc)
    add_running_furniture(doc)
    doc.core_properties.title = "专业认证智能评价与证据分析平台使用说明书"
    doc.core_properties.subject = "专业认证达成评价、证据追溯与AI辅助使用说明"
    doc.core_properties.author = "专业认证智能评价与证据分析平台"
    doc.core_properties.keywords = "专业认证, OBE, 达成评价, 证据分析, AI"

    add_cover(doc, focus_major["name"], focus_plan["name"])

    doc.add_page_break()
    doc.add_heading("文档说明", level=1)
    add_paragraph(
        doc,
        "本说明书面向课程教师、专业负责人、教学副院长、系统管理员和评审专家，说明当前可运行系统的主要业务流程、数据口径、操作方法及AI扩展边界。",
    )
    add_callout(
        doc,
        "重要说明",
        "当前版本已经具备培养方案导入、评价矩阵配置、达成计算和证据追溯能力；后续上传文件目前先完成归档，AI自动解析与教师确认流程属于下一阶段智能化功能。",
        "amber",
    )
    doc.add_heading("文档控制", level=2)
    add_table(
        doc,
        ["项目", "内容"],
        [
            ["文档名称", "专业认证智能评价与证据分析平台使用说明书"],
            ["版本", "V1.0"],
            ["适用系统", f"Schema {db.get('schemaVersion', '—')} · 当前工作站开发版"],
            ["重点专业", focus_major["name"]],
            ["重点方案", f"{focus_plan['name']}，适用{focus_plan['gradeStart']}—{focus_plan['gradeEnd']}级"],
            ["编制日期", date.today().strftime("%Y年%m月%d日")],
        ],
        [2700, 6660],
        9.5,
    )
    doc.add_heading("当前数据快照", level=2)
    add_table(
        doc,
        ["指标", "当前值", "说明"],
        [
            ["认证毕业要求", len(reqs), "编号1—12；校本0思想品德保留但不参与计算"],
            ["可评价指标点", len(indicators), "按培养方案版本管理"],
            ["必修支撑课程", len(support_course_ids), "选修课不参与毕业要求支撑"],
            ["培养方案支撑关系", len(support_links), "保留H/M/L原始关系"],
            ["已选评价关系", len(selected_evaluation_links), "由专业负责人配置，数据会随业务调整"],
            ["课程大纲文件", syllabus_count, "工作目录内DOCX/PDF索引"],
            ["证据 / 评价记录", f"{evidence_count} / {attainment_count}", "课程材料索引；评价记录按方案版本和年级隔离"],
        ],
        [2500, 1500, 5360],
        9.1,
    )

    doc.add_heading("目录", level=1)
    contents = [
        ("1", "平台概述", "定位、业务链和核心数据边界"),
        ("2", "启动、登录与公共操作", "服务启动、角色、方案和年级切换"),
        ("3", "培养方案与年级版本", "2022版、2026版及历史数据隔离"),
        ("4", "毕业要求与证据追溯", "从毕业要求下钻到课程、目标、评价与材料"),
        ("5", "支撑矩阵与指标点评价配置", "区分培养方案关系与实际评价权重"),
        ("6", "课程责任、档案和达成评价", "课程负责人分配、建档、上传与评价"),
        ("7", "毕业要求分析与持续改进", "按年级计算、覆盖率和闭环改进"),
        ("8", "评审材料查询与报告导出", "专家只读取证和CSV目录"),
        ("9", "AI智能化使用方式", "文档解析、异常检查、问答和报告起草"),
        ("10", "计算规则、权限和数据安全", "公式、状态判定、审计和备份"),
        ("11", "角色工作流程与常见问题", "按角色操作清单和故障处理"),
        ("附录", "课程档案清单", "理论课程与实践环节归档要求"),
    ]
    add_table(doc, ["章节", "名称", "主要内容"], contents, [1200, 2900, 5260], 9.4)
    add_callout(doc, "阅读建议", "课程教师重点阅读第2、6、9章；专业负责人重点阅读第3—10章；评审专家重点阅读第4、7、8章。", "green")

    chapter(doc, "1 平台概述", "平台以培养方案版本为主线，将课程、指标点、评价记录和证据材料组织成可追溯的数据链。")
    doc.add_heading("1.1 平台定位", level=2)
    add_bullets(
        doc,
        [
            "面向机械设计制造及其自动化、测控技术与仪器、车辆工程等认证专业，当前重点建设机自专业。",
            "支持同一专业多版培养方案并行，历史方案、历史年级和历史评价结果不被新方案覆盖。",
            "以课程目标达成为基础，按指标点评价配置汇总毕业要求，并将结果用于持续改进。",
            "为评审专家提供从毕业要求到原始课程材料的只读追溯入口。",
        ],
    )
    doc.add_heading("1.2 核心业务链", level=2)
    add_code(doc, "培养方案版本 → 毕业要求 → 指标点 → 支撑课程 → 评价课程与权重 → 年级课程评价 → 毕业要求达成 → 持续改进 → 证据归档")
    doc.add_heading("1.3 两类矩阵", level=2)
    add_table(
        doc,
        ["矩阵", "数据来源", "用途", "维护规则"],
        [
            ["课程支撑矩阵", "培养方案原件", "记录课程对指标点的H/M/L支撑关系", "保持与培养方案一致，不因评价取样而删除"],
            ["指标点评价矩阵", "专业负责人配置", "确定实际参与指标点汇总的课程及其权重", "只能从已有支撑课程中选择，权重合计100%"],
        ],
        [1900, 1800, 3100, 2560],
        9.1,
    )
    add_callout(doc, "原则", "支撑不等于全部参与评价。未被选入评价矩阵的课程仍保留培养方案支撑关系和证据材料，但不进入指标点数值汇总。", "blue")

    chapter(doc, "2 启动、登录与公共操作", "当前版本为浏览器访问的本地Web系统。用户进入后先确认账号、专业与培养方案、评价年级三个上下文。")
    doc.add_heading("2.1 启动当前工作站版本", level=2)
    add_steps(
        doc,
        [
            "打开PowerShell并进入 C:\\dcdpj\\accreditation-system。",
            "运行 node server.js；保持该窗口运行。",
            "在浏览器中访问 http://localhost:5177/。",
            "确认页面右上角显示正确账号、培养方案和评价年级。",
        ],
    )
    add_code(doc, "cd C:\\dcdpj\\accreditation-system\nnode server.js")
    doc.add_page_break()
    doc.add_heading("2.2 公共选择器", level=2)
    add_table(
        doc,
        ["控件", "作用", "注意事项"],
        [
            ["账号选择器", "切换课程教师、专业负责人、教学副院长或系统管理员", "页面和数据权限随角色改变"],
            ["培养方案选择器", "切换专业及培养方案版本", "评价矩阵、课程和材料均随版本切换"],
            ["评价年级选择器", "选择本次评价的学生年级", "只加载该年级的评价记录和改进结果"],
        ],
        [2100, 3300, 3960],
        9.3,
    )
    add_figure(doc, "01-dashboard.png", "达成评价驾驶舱与公共选择器", 1)
    doc.add_heading("2.3 驾驶舱使用", level=2)
    add_bullets(doc, ["核对当前专业、方案和适用年级。", "查看毕业要求、指标点、支撑课程和支撑关系数量。", "检查大纲匹配、评价记录和证据文件的接入状态。", "异常或缺失情况应进入对应业务页面处理，不能仅以驾驶舱数值作为正式结论。"])

    chapter(doc, "3 培养方案与年级版本", "培养方案一经用于某一级学生，不再被后续修订覆盖；新方案通过复制、修订、审核和发布形成新版本。")
    add_figure(doc, "02-plans.png", "培养方案版本管理页面", 2)
    doc.add_heading("3.1 当前版本关系", level=2)
    add_table(
        doc,
        ["专业", "培养方案", "适用年级", "当前状态"],
        [
            ["机械设计制造及其自动化", "2022版培养方案", "2022—2025级", "执行中"],
            ["机械设计制造及其自动化", "2026版培养方案（草稿）", "2026—2029级", "修订准备"],
            ["测控技术与仪器", "培养方案待导入", "待确认", "接口已预留"],
            ["车辆工程", "培养方案待导入", "待确认", "接口已预留"],
        ],
        [2600, 2800, 1800, 2160],
        9.2,
    )
    doc.add_heading("3.2 专业负责人操作", level=2)
    add_steps(doc, ["选择专业和培养方案版本。", "核对适用起止年级、总学分、发布状态和原始文件。", "修订时从旧版本复制形成草稿，不直接编辑执行中的历史方案。", "发布后绑定新的适用年级；旧版继续用于原年级评价和证据追溯。"])
    add_callout(doc, "禁止事项", "不得把2026版毕业要求、课程或评价权重覆盖到2022—2025级；转专业、复学和延长学制学生需保留培养方案认定记录。", "red")

    chapter(doc, "4 毕业要求与证据追溯", "毕业要求页面展示认证毕业要求1—12及34个指标点；校本0思想品德保留原始记录但不进入达成计算。")
    add_figure(doc, "03-requirements.png", "毕业要求与指标点总览", 3)
    doc.add_heading("4.1 查看毕业要求", level=2)
    add_steps(doc, ["进入“毕业要求与指标点”。", "展开目标毕业要求，查看指标点描述和阈值。", "单击毕业要求名称查看该要求下全部支撑课程。", "单击某个指标点，缩小到该指标点的支撑课程、评价用途和权重。"])
    doc.add_page_break()
    doc.add_heading("4.2 从指标点追溯课程与材料", level=2)
    add_figure(doc, "04-requirement-drill.png", "指标点下钻后的课程与评价用途", 4)
    add_bullets(
        doc,
        [
            "“支撑指标点”列显示培养方案H/M/L关系。",
            "“评价用途”列显示课程是否进入汇总及所占权重。",
            "单击课程可进入课程目标、大纲、评价记录和证据文件详情。",
            "未参与汇总的课程仍可作为培养方案支撑证据查询。",
        ],
    )

    chapter(doc, "5 支撑矩阵与指标点评价配置", "本章是达成评价的核心配置。支撑矩阵保真，评价矩阵负责取样和权重。")
    doc.add_heading("5.1 课程支撑矩阵", level=2)
    add_figure(doc, "05-support-matrix.png", "培养方案课程—指标点支撑矩阵", 5)
    add_bullets(doc, ["H、M、L分别表示强、中、弱支撑。", "选修课和校本0思想品德不进入认证毕业要求计算。", "本页用于核对培养方案原始关系；评价取样不得反向删除支撑关系。", "可导出支撑矩阵CSV用于审核和留档。"])
    doc.add_page_break()
    doc.add_heading("5.2 指标点评价课程与权重", level=2)
    add_figure(doc, "06-evaluation-config.png", "专业负责人配置指标点评价课程与权重", 6)
    add_steps(
        doc,
        [
            "切换为专业负责人账号，进入“指标点评价配置”。",
            "选择毕业要求和指标点，核对全部支撑候选课程。",
            "勾选实际用于该指标点评价的课程。",
            "分别填写课程评价权重，确保已选课程权重合计为100%。",
            "单击“保存本指标点配置”；系统验证权限、支撑关系和权重合计。",
            "切换年级仅用于查看该年级已有评价数据，评价方案仍绑定培养方案版本。",
        ],
    )
    add_callout(doc, "服务端校验", "系统管理员不能代替专业负责人配置；非支撑课程无法加入；已选课程权重小于等于0、超过100%或合计不等于100%时拒绝保存。", "green")

    chapter(doc, "6 课程责任、档案和达成评价", "专业负责人分配课程负责教师并决定哪些必修支撑课程建立完整档案；教师维护本人负责课程。")
    doc.add_heading("6.1 配置课程负责人和建档范围", level=2)
    add_figure(doc, "07-course-archive-config.png", "课程责任与课程档案范围配置", 7)
    add_steps(doc, ["进入“课程责任与档案”。", "从教师列表选择课程负责教师；教师负责课程数量不设固定下限。", "勾选“需要建档”或取消建档；全部必修支撑课程均可配置。", "逐门保存。选修课只在培养方案中体现，不建立课程档案。"])
    add_callout(doc, "范围说明", "通识教育、学科基础、专业基础、专业课程和集中实践环节都可以由专业负责人自主确定是否建立完整课程档案。", "blue")
    doc.add_page_break()
    doc.add_heading("6.2 查看课程达成评价", level=2)
    add_figure(doc, "08-course-attainment.png", "课程达成评价汇总", 8)
    add_bullets(doc, ["课程教师只能查看本人负责课程。", "页面按年级展示课程—指标点评价记录、阶段均值、数据质量和原始评价表。", "“进入毕业要求汇总”列显示当前评价矩阵是否选用该课程及权重。", "同一课程同一指标点存在多条班级记录时，系统先计算课程层平均值。"])
    doc.add_page_break()
    doc.add_heading("6.3 上传和维护课程档案", level=2)
    add_figure(doc, "10-materials.png", "课程资料管理与档案上传入口", 9)
    add_steps(doc, ["进入“课程资料管理”。", "选择已分配且已设置建档的课程。", "选择资料类别和适用年级；共享材料可不选年级。", "选择文件并填写备注后上传。", "上传后在资料列表中核对课程、类别、年级、指标点和来源。"])
    add_paragraph(doc, "支持的文件类型：DOC/DOCX、PDF、XLS/XLSX/XLSM、PPTX、ZIP、PNG/JPG、TXT、CSV；单个文件不超过30MB。", bold_prefix="支持的文件类型：")
    add_callout(doc, "当前解析状态", "后续上传文件当前先完成归档和索引，不会自动写入正式达成值。AI解析功能启用后，应先生成解析预览，再由课程教师确认入库。", "amber")

    chapter(doc, "7 毕业要求分析与持续改进", "系统按选定年级独立汇总，缺失评价数据不按0分处理，而是降低数据权重覆盖率并标记为阶段结果。")
    add_figure(doc, "09-requirement-attainment.png", "按年级计算的毕业要求阶段达成情况", 10)
    doc.add_heading("7.1 读取分析结果", level=2)
    add_table(
        doc,
        ["字段", "含义", "处理建议"],
        [
            ["评价配置", "该毕业要求下已完成配置的指标点及评价课程项数量", "配置不足时返回指标点评价配置页面"],
            ["数据权重覆盖", "已取得数据的评价课程权重占比", "不足100%时检查课程评价资料"],
            ["阶段值", "按可用课程权重计算的当前值", "覆盖不足时不能直接作为正式归档结论"],
            ["最低指标点", "当前可用数据中达成值最低的指标点", "优先开展原因分析"],
            ["状态", "达成、未达成、阶段达成、阶段预警或无数据", "结合覆盖率和阈值判断"],
        ],
        [1900, 4100, 3360],
        9.1,
    )
    doc.add_heading("7.2 持续改进闭环", level=2)
    add_code(doc, "评价与取证 → 问题识别 → 原因分析 → 措施执行 → 下一轮效果验证")
    add_steps(doc, ["选择年级并确认低达成或低覆盖指标点。", "追溯到评价课程、考核环节和原始材料。", "记录问题、原因、措施、责任人和完成期限。", "下一评价周期使用同一培养方案口径验证效果。", "经专业负责人和教学副院长审核后归档。"])

    chapter(doc, "8 评审材料查询与报告导出", "专家入口强调只读、按年级隔离和来源可追溯；材料查询不会改变业务数据。")
    add_figure(doc, "11-expert-review.png", "按毕业要求组织的专家只读材料包", 11)
    doc.add_heading("8.1 专家查询步骤", level=2)
    add_steps(doc, ["选择培养方案和评价年级。", "进入“评审材料查询”，选择毕业要求。", "查看指标点、支撑课程、评价用途、评价记录和证据完整性。", "单击文件打开原件，或导出本年级材料目录。", "进一步单击课程，查看课程目标和评价来源。"])
    add_callout(doc, "证据链要求", "任何达成值都应能追溯到评价课程、课程目标、考核依据、原始评价表和对应年级。AI问答也必须返回这些来源，不能只给文字结论。", "green")
    doc.add_page_break()
    doc.add_heading("8.2 报告导出", level=2)
    add_figure(doc, "12-reports.png", "报告与目录导出中心", 12)
    add_table(
        doc,
        ["导出项", "内容", "典型用途"],
        [
            ["课程支撑矩阵", "培养方案H/M/L原始关系", "方案审核、认证附件"],
            ["指标点评价配置", "评价课程、支撑强度、评价权重和配置来源", "评价口径审核"],
            ["课程资料总目录", "全部课程档案文件索引", "档案检查和材料盘点"],
            ["毕业要求评审目录", "指定年级、指定毕业要求下的材料目录", "专家进校检查"],
        ],
        [2300, 3700, 3360],
        9.2,
    )

    chapter(doc, "9 AI智能化使用方式", "AI用于资料理解、辅助检查、检索和报告起草；规则计算、业务审批和正式结论仍由系统与责任人控制。")
    doc.add_heading("9.1 当前能力与AI扩展", level=2)
    add_table(
        doc,
        ["场景", "当前系统", "AI接入后", "人工确认"],
        [
            ["历史资料导入", "批量解析培养方案、大纲和既有评价表", "识别更多非标准表格和扫描件", "导入校验"],
            ["后续文件上传", "归档、分类、索引和权限检查", "自动识别文件类型并提取课程目标达成数据", "课程教师确认"],
            ["目标与指标点", "按大纲和培养方案展示既有映射", "发现遗漏、冲突和语义不一致", "专业负责人确认"],
            ["材料完整性", "按模板统计文件数量", "识别材料内容是否匹配、是否重复或版本错误", "课程教师复核"],
            ["专家问答", "按毕业要求检索和打开材料", "自然语言问答并返回文件、课程、指标点和页码", "只读使用"],
            ["持续改进", "显示低达成和低覆盖线索", "起草原因分析、措施和验证建议", "专业负责人审批"],
        ],
        [1700, 2400, 3400, 1860],
        8.7,
    )
    doc.add_heading("9.2 AI自动解析建议流程", level=2)
    add_code(doc, "上传 → 安全检查 → 文档分类 → 表格/OCR提取 → 课程目标匹配 → 数据校验 → 解析预览 → 教师确认 → 正式入库 → 重新计算")
    add_table(
        doc,
        ["文件类型", "自动解析可行性", "处理方式"],
        [
            ["Excel/XLSX", "高", "读取单元格、公式、权重和达成值，优先支持"],
            ["规范Word/DOCX", "较高", "提取表格标题、课程目标和评价结果"],
            ["文本型PDF", "中", "提取文本和表格，保留页码坐标"],
            ["扫描PDF/图片", "依赖OCR", "识别后必须显示置信度并人工确认"],
            ["ZIP课程档案", "中", "解压、分类，再对评价表和关键材料解析"],
        ],
        [2200, 1900, 5260],
        9.1,
    )
    doc.add_heading("9.3 推荐的AI问答示例", level=2)
    add_bullets(
        doc,
        [
            "“毕业要求3.2由哪些课程评价？每门课程权重是多少？”",
            "“列出2022级毕业要求1的数据覆盖不足项及对应缺失材料。”",
            "“机械原理课程档案缺少哪些模板材料？”",
            "“比较2022版与2026版培养方案的毕业要求和支撑课程变化。”",
            "“根据指标点8.2的低达成情况起草持续改进分析，但不要修改正式数据。”",
        ],
    )
    add_callout(doc, "AI边界", "AI不得直接修改培养方案支撑矩阵、指标点评价权重、正式达成值和审批状态；任何自动提取或建议都必须保留来源并经过责任人确认。", "red")

    chapter(doc, "10 计算规则、权限和数据安全", "本章用于解释系统为什么得到某个数值，以及谁可以改变评价口径。")
    doc.add_heading("10.1 指标点计算", level=2)
    add_paragraph(doc, "同一课程、同一年级、同一指标点存在多条班级评价记录时，先求课程层平均值：")
    add_code(doc, "V(c,i,g) = mean(该课程c在年级g对指标点i的全部有效评价记录)")
    add_paragraph(doc, "指标点达成值按专业负责人配置的评价权重汇总：")
    add_code(doc, "A(i,g) = Σ[w(c,i) × V(c,i,g)] ÷ Σ[有数据课程的w(c,i)]")
    add_paragraph(doc, "其中所有已选课程权重必须合计1.00。缺少评价数据的课程不计0分，但会降低数据权重覆盖率：")
    add_code(doc, "Coverage(i,g) = Σ[有数据课程的w(c,i)] ÷ Σ[全部已选课程的w(c,i)]")
    doc.add_heading("10.2 毕业要求计算", level=2)
    add_paragraph(doc, "毕业要求达成值由所属指标点按指标点权重汇总；当前指标点权重默认为等权。数据不足时输出阶段结果，不替代正式审核结论。")
    add_table(
        doc,
        ["数据与阈值情况", "系统状态", "解释"],
        [
            ["配置完整、覆盖100%、达到阈值", "达成", "可进入审核流程"],
            ["配置完整、覆盖100%、低于阈值", "未达成", "应建立改进任务"],
            ["有数值但覆盖不足", "阶段达成/阶段预警", "不能作为最终结论"],
            ["无可用评价数据", "无数据", "检查课程评价或年级范围"],
            ["指标点评价方案未配置", "评价方案待配置", "由专业负责人处理"],
        ],
        [3600, 2200, 3560],
        9.1,
    )
    doc.add_heading("10.3 权限边界", level=2)
    role_rows = []
    for role in db.get("roles", []):
        role_rows.append([role["name"], role["scope"], role["summary"]])
    add_table(doc, ["角色", "数据范围", "主要责任"], role_rows, [1700, 3100, 4560], 8.9)
    doc.add_heading("10.4 数据安全与备份", level=2)
    add_bullets(doc, ["学生成绩、学生成果和评价材料按角色与课程范围访问。", "系统上传文件保存在uploads目录，结构化业务数据保存在data/db.json。", "迁移、升级或重建数据前备份整个data和uploads目录。", "正式部署应启用统一身份认证、HTTPS、病毒扫描、操作日志和定期备份。", "云端AI处理学生材料前应完成脱敏、数据授权和服务协议审查；敏感场景优先使用校内部署模型。"])

    chapter(doc, "11 角色工作流程与常见问题", "不同角色使用同一系统，但操作责任和审批权限不同。")
    doc.add_heading("11.1 课程教师", level=2)
    add_steps(doc, ["登录后在“我的工作台”确认本人负责课程。", "核对课程大纲、课程目标、考核项和指标点映射。", "维护课程档案并上传本年级评价表和支撑材料。", "检查AI或系统解析预览，确认后提交课程评价。", "根据反馈补充材料并记录课程持续改进。"])
    doc.add_heading("11.2 专业负责人", level=2)
    add_steps(doc, ["维护培养方案版本、毕业要求和支撑矩阵。", "分配课程负责教师并设置课程建档范围。", "逐指标点配置评价课程和权重。", "检查年级数据覆盖率和毕业要求阶段结果。", "建立改进任务，组织审核并导出认证材料。"])
    doc.add_heading("11.3 教学副院长", level=2)
    add_steps(doc, ["审核培养方案发布与版本冻结。", "检查评价方案、证据完整性和低达成风险。", "审定毕业要求达成结论。", "督办持续改进并审核报告归档。"])
    doc.add_heading("11.4 系统管理员", level=2)
    add_steps(doc, ["维护账号、角色、组织和基础字典。", "配置统一身份认证及教务数据接口。", "执行备份、恢复和运行检查。", "不得代替专业负责人修改指标点评价方案或业务结论。"])
    doc.add_heading("11.5 常见问题", level=2)
    faq = [
        ("看不到某门课程", "先确认培养方案版本、课程性质和当前账号的数据范围；教师只能看到本人负责课程。"),
        ("课程不能上传资料", "确认课程为必修支撑课程、已设置建档、已分配当前教师，且文件类型和大小符合要求。"),
        ("指标点权重无法保存", "检查已选课程是否均为支撑课程，单项权重大于0且合计为100%。"),
        ("毕业要求只有阶段结果", "检查评价方案是否完整、已选课程是否有当前年级评价数据以及数据权重覆盖率。"),
        ("切换年级后结果为空", "该年级可能尚未上传或解析课程评价资料；其他年级数据不会自动混入。"),
        ("上传后没有自动生成达成值", "当前版本上传先归档；AI解析启用后仍需教师确认解析结果才会正式入库。"),
        ("专家找不到某项材料", "从毕业要求进入评审材料查询，确认年级和毕业要求，再检查课程是否设置建档及材料是否标注正确。"),
        ("系统无法访问", "确认node服务正在运行、5177端口未被占用，并检查浏览器地址是否为http://localhost:5177/。"),
    ]
    add_table(doc, ["问题", "处理方法"], faq, [3100, 6260], 9.2)

    chapter(doc, "附录A 课程档案清单", "专业负责人可在全部必修支撑课程中自主确定建档范围。理论课程和实践环节分别使用不同模板。")
    templates = {item["id"]: item for item in db.get("materialTemplates", [])}
    theory_items = [item["name"] for item in templates.get("theory-course-archive", {}).get("items", [])]
    practice_items = [item["name"] for item in templates.get("practice-course-archive", {}).get("items", [])]
    doc.add_heading("A.1 理论课程档案模板", level=2)
    add_table(doc, ["序号", "归档材料"], [[index + 1, name] for index, name in enumerate(theory_items)], [1100, 8260], 9.3)
    doc.add_heading("A.2 实践环节档案模板", level=2)
    add_table(doc, ["序号", "归档材料"], [[index + 1, name] for index, name in enumerate(practice_items)], [1100, 8260], 9.3)
    add_callout(doc, "学生成果样本", "学生成果文件夹在系统中仅按学生姓名和文件夹路径显示；单击后打开所在文件夹，不在列表中展开学生全部具体文件。", "blue")

    chapter(doc, "附录B 上线前检查清单", "用于每轮评价、专家检查或系统迁移前的快速核对。")
    checklist = [
        "培养方案版本与适用年级绑定正确。",
        "毕业要求1—12及指标点已审核，校本0不进入计算。",
        "课程支撑矩阵与培养方案原件一致。",
        "每个指标点评价课程和权重已由专业负责人确认，权重合计100%。",
        "课程负责教师和课程建档范围已配置。",
        "当前年级评价表、大纲、评分标准和学生成果已归档。",
        "低覆盖、低达成和异常权重已处理。",
        "持续改进任务包含原因、措施、责任人、期限和验证方式。",
        "专家材料目录可导出，关键原件可打开。",
        "data与uploads目录已完成备份。",
        "AI生成内容均有来源、置信度和人工确认记录。",
    ]
    add_table(doc, ["检查", "验收项", "结果"], [["□", item, "□通过  □待处理"] for item in checklist], [850, 6500, 2010], 9.2)

    update_fields = doc.settings.element.find(qn("w:updateFields"))
    if update_fields is None:
        update_fields = OxmlElement("w:updateFields")
        doc.settings.element.append(update_fields)
    update_fields.set(qn("w:val"), "true")
    doc.save(OUTPUT)
    print(OUTPUT)


if __name__ == "__main__":
    main()
