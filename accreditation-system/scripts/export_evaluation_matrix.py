import io
import json
import re
import sys
from datetime import datetime

from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter


BLUE = "1677D2"
LIGHT_BLUE = "DDEEFF"
PALE_BLUE = "F2F7FC"
GREEN = "E2F0D9"
RED = "FCE4D6"
GRAY = "E7E6E6"
WHITE = "FFFFFF"
THIN = Side(style="thin", color="B7C9DB")


def clean_payload(value):
    if isinstance(value, dict):
        return {clean_payload(key): clean_payload(item) for key, item in value.items()}
    if isinstance(value, list):
        return [clean_payload(item) for item in value]
    if isinstance(value, str):
        value = value.encode("utf-8", "replace").decode("utf-8")
        return ILLEGAL_CHARACTERS_RE.sub("", value)
    return value


def style_title(ws, text, last_column):
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=last_column)
    cell = ws.cell(1, 1, text)
    cell.font = Font(name="Microsoft YaHei", size=16, bold=True, color=WHITE)
    cell.fill = PatternFill("solid", fgColor=BLUE)
    cell.alignment = Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[1].height = 30


def style_header(row):
    for cell in row:
        cell.font = Font(name="Microsoft YaHei", bold=True, color=WHITE)
        cell.fill = PatternFill("solid", fgColor=BLUE)
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)


def style_body(row):
    for cell in row:
        cell.font = Font(name="Microsoft YaHei", size=10)
        cell.alignment = Alignment(vertical="center", wrap_text=True)
        cell.border = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)


def safe_sheet_name(code, name, existing):
    base = re.sub(r"[\\/*?:\[\]]", "-", f"要求{code}-{name}")[:31]
    candidate = base
    suffix = 2
    while candidate in existing:
        tail = f"-{suffix}"
        candidate = f"{base[:31-len(tail)]}{tail}"
        suffix += 1
    return candidate


def set_widths(ws, widths):
    for index, width in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(index)].width = width


def add_overview(wb, payload):
    ws = wb.active
    ws.title = "评价配置总览"
    style_title(ws, "指标点评价课程与权重配置总览", 8)
    ws.merge_cells("A2:H2")
    ws["A2"] = f"培养方案：{payload['plan'].get('name', '')}    导出时间：{payload.get('exportedAt', '')}"
    ws["A2"].font = Font(name="Microsoft YaHei", color="44546A")
    ws["A2"].alignment = Alignment(horizontal="left")
    headers = ["毕业要求", "毕业要求名称", "指标点", "指标点说明", "评价课程数", "权重合计", "配置状态", "备注"]
    ws.append([])
    ws.append(headers)
    style_header(ws[4])

    for requirement in payload["requirements"]:
        for indicator in requirement["indicators"]:
            total = indicator["selectedWeight"]
            selected_count = len(indicator["selectedCourses"])
            configured = selected_count > 0 and abs(total - 1) <= 0.001
            ws.append([
                requirement["code"],
                requirement["name"],
                indicator["code"],
                indicator["desc"],
                selected_count,
                total,
                "配置完成" if configured else "待完善",
                "" if configured else ("尚未选择评价课程" if selected_count == 0 else "评价权重合计应为100%"),
            ])
            row = ws[ws.max_row]
            style_body(row)
            row[5].number_format = "0.00%"
            row[6].fill = PatternFill("solid", fgColor=GREEN if configured else RED)
            row[6].font = Font(name="Microsoft YaHei", bold=True, color="375623" if configured else "9C0006")

    ws.freeze_panes = "A5"
    ws.auto_filter.ref = f"A4:H{ws.max_row}"
    set_widths(ws, [12, 18, 12, 52, 12, 13, 14, 28])
    ws.sheet_view.showGridLines = False
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.sheet_properties.pageSetUpPr.fitToPage = True


def add_requirement_sheet(wb, payload, requirement):
    name = safe_sheet_name(requirement["code"], requirement["name"], wb.sheetnames)
    ws = wb.create_sheet(name)
    style_title(ws, f"毕业要求{requirement['code']}  {requirement['name']}：指标点评价课程与权重", 8)
    ws.merge_cells("A2:H2")
    ws["A2"] = requirement.get("desc", "")
    ws["A2"].font = Font(name="Microsoft YaHei", color="44546A")
    ws["A2"].alignment = Alignment(wrap_text=True, vertical="center")
    ws.row_dimensions[2].height = 34
    row_index = 4

    for indicator in requirement["indicators"]:
        ws.merge_cells(start_row=row_index, start_column=1, end_row=row_index, end_column=10)
        section = ws.cell(row_index, 1, f"指标点 {indicator['code']}  {indicator['desc']}")
        section.font = Font(name="Microsoft YaHei", bold=True, color="1F4E78")
        section.fill = PatternFill("solid", fgColor=LIGHT_BLUE)
        section.alignment = Alignment(vertical="center", wrap_text=True)
        section.border = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
        ws.row_dimensions[row_index].height = 28
        row_index += 1

        headers = ["序号", "课程代码", "评价课程", "课程类别", "选课属性", "选择组课程", "培养方案支撑强度", "评价权重", "配置来源", "配置说明"]
        for column, value in enumerate(headers, 1):
            ws.cell(row_index, column, value)
        style_header(ws[row_index])
        row_index += 1

        courses = indicator["selectedCourses"]
        if courses:
            for sequence, course in enumerate(courses, 1):
                ws.append([
                    sequence,
                    course.get("code", ""),
                    course.get("name", ""),
                    course.get("category", ""),
                    course.get("selectionType", ""),
                    " / ".join(course.get("selectionOptions", [])),
                    course.get("level", ""),
                    course.get("weight", 0),
                    course.get("source", ""),
                    "参与该指标点达成情况评价",
                ])
                style_body(ws[row_index])
                ws.cell(row_index, 1).alignment = Alignment(horizontal="center", vertical="center")
                ws.cell(row_index, 7).alignment = Alignment(horizontal="center", vertical="center")
                ws.cell(row_index, 8).number_format = "0.00%"
                ws.cell(row_index, 8).alignment = Alignment(horizontal="center", vertical="center")
                row_index += 1
        else:
            ws.merge_cells(start_row=row_index, start_column=1, end_row=row_index, end_column=10)
            empty = ws.cell(row_index, 1, "未配置参与评价的课程")
            empty.font = Font(name="Microsoft YaHei", italic=True, color="9C0006")
            empty.fill = PatternFill("solid", fgColor=RED)
            empty.alignment = Alignment(horizontal="center", vertical="center")
            empty.border = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
            row_index += 1

        total = indicator["selectedWeight"]
        valid = bool(courses) and abs(total - 1) <= 0.001
        ws.merge_cells(start_row=row_index, start_column=1, end_row=row_index, end_column=7)
        ws.cell(row_index, 1, "指标点评价权重合计")
        ws.cell(row_index, 8, total)
        ws.cell(row_index, 8).number_format = "0.00%"
        ws.merge_cells(start_row=row_index, start_column=9, end_row=row_index, end_column=10)
        ws.cell(row_index, 9, "配置正确" if valid else "待完善：权重合计应为100%")
        for cell in ws[row_index]:
            cell.font = Font(name="Microsoft YaHei", bold=True, color="375623" if valid else "9C0006")
            cell.fill = PatternFill("solid", fgColor=GREEN if valid else RED)
            cell.alignment = Alignment(horizontal="center", vertical="center")
            cell.border = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
        row_index += 2

    ws.freeze_panes = "A4"
    set_widths(ws, [8, 16, 28, 18, 12, 42, 20, 14, 18, 30])
    ws.sheet_view.showGridLines = False
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.print_title_rows = "1:2"


def add_candidates(wb, payload):
    ws = wb.create_sheet("候选课程明细")
    style_title(ws, "培养方案支撑课程与指标点评价选用情况", 12)
    headers = ["毕业要求", "毕业要求名称", "指标点", "指标点说明", "课程代码", "课程名称", "课程类别", "选课属性", "选择组课程", "支撑强度", "参与评价", "评价权重"]
    ws.append([])
    ws.append(headers)
    style_header(ws[3])
    for requirement in payload["requirements"]:
        for indicator in requirement["indicators"]:
            for course in indicator["candidateCourses"]:
                ws.append([
                    requirement["code"], requirement["name"], indicator["code"], indicator["desc"],
                    course.get("code", ""), course.get("name", ""), course.get("category", ""),
                    course.get("selectionType", ""), " / ".join(course.get("selectionOptions", [])),
                    course.get("level", ""), "是" if course.get("selected") else "否",
                    course.get("weight", 0) if course.get("selected") else 0,
                ])
                style_body(ws[ws.max_row])
                ws.cell(ws.max_row, 11).fill = PatternFill("solid", fgColor=GREEN if course.get("selected") else GRAY)
                ws.cell(ws.max_row, 12).number_format = "0.00%"
    ws.freeze_panes = "A4"
    ws.auto_filter.ref = f"A3:L{ws.max_row}"
    set_widths(ws, [12, 18, 12, 48, 16, 28, 18, 12, 42, 14, 13, 14])
    ws.sheet_view.showGridLines = False
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.sheet_properties.pageSetUpPr.fitToPage = True


def main():
    payload = clean_payload(json.loads(sys.stdin.buffer.read().decode("utf-8")))
    workbook = Workbook()
    workbook.properties.title = "指标点评价课程与权重配置"
    workbook.properties.subject = payload.get("plan", {}).get("name", "")
    workbook.properties.creator = "专业认证智能评价与证据分析平台"
    workbook.properties.created = datetime.now()

    add_overview(workbook, payload)
    for requirement in payload["requirements"]:
        add_requirement_sheet(workbook, payload, requirement)
    add_candidates(workbook, payload)

    buffer = io.BytesIO()
    workbook.save(buffer)
    sys.stdout.buffer.write(buffer.getvalue())


if __name__ == "__main__":
    main()
