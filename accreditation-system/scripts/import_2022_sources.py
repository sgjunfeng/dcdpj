from __future__ import annotations

import json
import re
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from statistics import mean

import pdfplumber
from docx import Document
from openpyxl import load_workbook
from pypdf import PdfReader


ROOT = Path(__file__).resolve().parents[2]
APP_ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = APP_ROOT / "data"
PLAN_PATTERN = "*2022*-2025*.docx"
PLAN_CACHE_PATH = DATA_DIR / "plan-source-cache.docx"
CREDIT_WORKBOOK_PATH = ROOT / "2022培养方案数据计算表格-2025修订版.xlsx"
CREDIT_WORKSHEET_NAME = "课程体系学分结构表"
TEACHER_LIST_PATH = Path(r"C:\bspy-v1.0-20260626-1857\毕业设计指导老师名单.txt")
THRESHOLD = 0.70
LEVEL_WEIGHTS = {"H": 1.0, "M": 0.7, "L": 0.4}
INDICATOR_RE = re.compile(r"(?:指标点)?((?:[1-9]|1[0-2])\.[1-4])")

THEORY_ARCHIVE_ITEMS = [
    ("1", "课程教学大纲", "课程大纲"),
    ("2", "课程教学大纲合理性审查表", "审核审查材料"),
    ("3", "教学日历", "教学过程材料"),
    ("4", "教案", "教学过程材料"),
    ("5", "课程考核及评价依据合理性审查表", "审核审查材料"),
    ("6", "课程目标达成评价-年级用表", "达成评价表"),
    ("7", "课程目标达成评价与持续改进报告", "持续改进材料"),
    ("8", "课程目标达成评价与持续改进措施合理性审查表", "审核审查材料"),
    ("9", "形成性评价过程材料（作业、测验样本）", "学生学习成果"),
    ("10", "课程考核试卷材料（命题审查、命题明细、评分标准、参考答案、达成评价表及试卷样本等）", "课程考核材料"),
]

PRACTICE_ARCHIVE_ITEMS = [
    ("1", "课程教学大纲", "课程大纲"),
    ("2", "课程教学大纲合理性审查表", "审核审查材料"),
    ("3", "课程考核及评价依据合理性审查表", "审核审查材料"),
    ("4", "成绩统计表和课程成绩单", "课程考核材料"),
    ("5", "课程目标达成情况分析表", "达成评价表"),
    ("6", "课程目标达成评价与持续改进报告", "持续改进材料"),
    ("7", "课程目标达成评价与持续改进措施合理性审查表", "审核审查材料"),
    ("8", "毕业论文（设计）过程材料样本", "学生学习成果"),
    ("9", "毕业论文（设计）评定材料样本", "课程考核材料"),
    ("10", "学生成果资料样本（按学生文件夹归档）", "学生成果文件夹"),
]

STUDENT_SAMPLE_TERMS = ("成果资料样本", "成本资料样本", "学生成果样本", "学生作品样本", "报告样本")
STUDENT_FOLDER_STOP_TERMS = (
    "模型",
    "图纸",
    "程序",
    "报告",
    "说明书",
    "源文件",
    "格式",
    "过程",
    "评定",
    "记录",
    "附件",
    "计算",
    "样本",
    "资料汇总",
    "机自",
    "优秀",
    "良好",
    "中等",
    "合格",
    "及格",
    "工艺课设",
    "课程设计",
)


def clean(text: str | None) -> str:
    return re.sub(r"\s+", "", text or "").strip()


def plain(text: str | None) -> str:
    return " ".join((text or "").split()).strip()


def numeric_text(text: str | None) -> str:
    value = plain(text).replace("*", "").strip()
    return value if re.fullmatch(r"\d+(?:\.\d+)?", value) else ""


def normalize_name(text: str | None) -> str:
    value = clean(text)
    value = re.sub(r"^\d+[.．、-]?", "", value)
    value = value.replace("《", "").replace("》", "")
    value = value.replace("（", "(").replace("）", ")")
    value = value.replace("Ⅰ", "I").replace("Ⅱ", "II")
    value = value.replace("及其自动化", "")
    value = value.replace("机自专业", "").replace("机自", "")
    value = value.replace("课程", "").replace("大纲", "")
    value = re.sub(r"\([^)]*(本科|普通班|学时|综合).*?\)", "", value)
    value = re.sub(r"[-_—/·,，。()（）\s]", "", value)
    aliases = {
        "机械结构有限元及应用": "机械结构有限元分析",
        "机器视觉与传感器技术": "机器视觉与传感技术",
        "大数据与云计算": "大数据与云计算技术",
        "云计算技术与应用": "大数据与云计算技术",
        "CADCAMCAE": "综合分析模块",
        "机械系统性能分析": "综合分析模块",
        "机电系统性能分析": "综合分析模块",
        "机电设备控制系统设计": "综合设计",
        "机电设备控制系统统计": "综合设计",
        "机电传动控制设计": "综合设计",
        "机械制造工艺规划": "综合设计",
        "典型零件工艺设计": "综合设计",
        "机械制造装备设计": "综合设计",
        "数控技术与编程设计": "综合设计",
        "微机原理及应用设计": "综合设计",
        "机器人结构设计": "机器人技术综合实践",
        "机器人运动控制": "机器人技术综合实践",
        "专业综合实验I": "专业综合实验",
        "专业综合实验II": "专业综合实验",
        "机械工程基础实验": "机械工程基础实验",
        "毕业设计2025": "毕业设计",
        "专业毕业设计": "毕业设计",
    }
    return aliases.get(value, value)


def course_requirement_type(nature: str | None) -> str:
    return "选修课" if "选修" in clean(nature) else "必修课"


def course_selection_type(requirement_type: str, name: str = "", selection_rule: str = "", notes: str = "") -> str:
    if requirement_type != "选修课":
        return "必修"
    combined = clean(f"{selection_rule} {notes}")
    if re.search(r"(?:2选1|二选一)", combined):
        return "二选一"
    if "限选" in combined and clean(name) in combined:
        return "限选"
    return "任选"


def selection_participates(requirement_type: str, selection_type: str) -> bool:
    return requirement_type == "必修课" or selection_type in {"限选", "二选一"}


def course_participates(course) -> bool:
    if "participatesInAttainment" in course:
        return course.get("participatesInAttainment") is not False
    return selection_participates(
        course.get("requirementType", "必修课"),
        course.get("selectionType", "必修"),
    )


def readable_docx(path: Path) -> bool:
    try:
        with zipfile.ZipFile(path) as package:
            return package.testzip() is None
    except (OSError, zipfile.BadZipFile):
        return False


def find_source_paths() -> tuple[Path, Path, Path, Path]:
    plan_source = next(ROOT.glob(PLAN_PATTERN))
    plan = plan_source if readable_docx(plan_source) else PLAN_CACHE_PATH
    if not readable_docx(plan):
        raise RuntimeError("培养方案原件当前不可读，且没有可用的只读解析副本")
    syllabus_dir = next(
        path
        for path in ROOT.iterdir()
        if path.is_dir() and path.name.startswith("2022") and "大纲" in path.name
    )
    evaluation_dir = next(
        path for path in ROOT.iterdir() if path.is_dir() and path.name.startswith("2024-2025")
    )
    return plan, plan_source, syllabus_dir, evaluation_dir


def parse_teacher_list(path: Path = TEACHER_LIST_PATH):
    if not path.exists():
        return []
    teachers = []
    seen = set()
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        parts = [plain(item) for item in line.split("\t")]
        if len(parts) < 2 or parts[0] in {"工号", "教师工号"}:
            continue
        employee_no, name = parts[0], parts[1]
        if not employee_no or not name or employee_no in seen:
            continue
        seen.add(employee_no)
        teachers.append(
            {
                "id": f"teacher-{employee_no}",
                "employeeNo": employee_no,
                "name": name,
                "collegeId": "college-me",
                "majorIds": ["m-me"],
                "defaultRoleId": "role-teacher",
                "teacherType": "毕业设计指导教师",
                "canTeach": True,
                "graduationProjectAdvisor": True,
                "status": "在岗",
                "sourcePath": str(path),
            }
        )
    return teachers


def find_course_material_root(year_dir: Path) -> Path | None:
    if not year_dir.exists():
        return None
    return next(
        (
            path
            for path in year_dir.iterdir()
            if path.is_dir() and "课程目标达成情况评价" in path.name
        ),
        None,
    )


def find_course_material_roots(evaluation_dir: Path):
    roots = []
    for year_dir in (ROOT / "2023-2024年", evaluation_dir):
        material_root = find_course_material_root(year_dir)
        if material_root and material_root not in roots:
            roots.append(material_root)
    return roots


def archive_type_from_course(course) -> str:
    name = clean(course.get("name"))
    category = clean(course.get("category"))
    nature = clean(course.get("nature"))
    practical_terms = (
        "课程设计",
        "毕业设计",
        "实习",
        "实践",
        "实验",
        "工程训练",
        "专业认识",
        "综合分析模块",
        "综合课程设计",
    )
    return (
        "实践环节"
        if any(term in name for term in practical_terms)
        or "实践教学" in category
        or "集中实践环节" in category
        or "实践" in nature
        else "理论课程"
    )


def assign_archive_types(courses, material_roots):
    for course in courses:
        category = clean(course.get("category"))
        archive_eligible = course_participates(course) and course.get("inSupportMatrix", False)
        archive_required = archive_eligible and (
            "专业教育/专业课程" in category
            or "集中实践环节" in category
        )
        course["archiveType"] = archive_type_from_course(course)
        course["archiveEligible"] = archive_eligible
        course["archiveRequired"] = archive_required
        course["archiveTemplateId"] = (
            "practice-course-archive"
            if archive_eligible and course["archiveType"] == "实践环节"
            else "theory-course-archive" if archive_eligible else ""
        )
        course["archiveReferencePath"] = ""

    reference_root = next(
        (root for root in material_roots if root.parts[-2] == "2023-2024年"),
        material_roots[0] if material_roots else None,
    )
    if not reference_root:
        return

    folders = [path for path in reference_root.iterdir() if path.is_dir()]
    folders.sort(key=lambda path: int(re.match(r"^(\d+)", path.name).group(1)) if re.match(r"^(\d+)", path.name) else 999)
    for folder in folders:
        course = match_course_from_path(folder / "placeholder.file", reference_root, courses)
        if not course:
            continue
        prefix = re.match(r"^(\d+)", folder.name)
        archive_type = "实践环节" if prefix and int(prefix.group(1)) >= 26 else "理论课程"
        course["archiveType"] = archive_type
        course["archiveTemplateId"] = (
            "practice-course-archive"
            if course.get("archiveEligible") and archive_type == "实践环节"
            else "theory-course-archive" if course.get("archiveEligible") else ""
        )
        course["archiveReferencePath"] = str(folder.relative_to(ROOT))


def build_material_templates(material_roots):
    reference_root = next(
        (root for root in material_roots if root.parts[-2] == "2023-2024年"),
        material_roots[0] if material_roots else None,
    )
    theory_path = ""
    practice_path = ""
    if reference_root:
        theory = next((path for path in reference_root.iterdir() if path.is_dir() and path.name.startswith("1.")), None)
        practice = next((path for path in reference_root.iterdir() if path.is_dir() and path.name.startswith("26.")), None)
        theory_path = str(theory.relative_to(ROOT)) if theory else ""
        practice_path = str(practice.relative_to(ROOT)) if practice else ""

    def template(template_id, name, scope, reference_path, items):
        return {
            "id": template_id,
            "name": name,
            "scope": scope,
            "referencePath": reference_path,
            "items": [
                {"code": code, "name": item_name, "materialType": material_type}
                for code, item_name, material_type in items
            ],
        }

    return [
        template(
            "theory-course-archive",
            "理论课程档案模板",
            "理论课程",
            theory_path,
            THEORY_ARCHIVE_ITEMS,
        ),
        template(
            "practice-course-archive",
            "实践环节档案模板",
            "实践环节",
            practice_path,
            PRACTICE_ARCHIVE_ITEMS,
        ),
    ]


def is_actual_syllabus(path: Path) -> bool:
    if not path.is_file() or path.suffix.lower() not in {".doc", ".docx", ".pdf"}:
        return False
    if APP_ROOT in path.parents:
        return False
    name = clean(path.name)
    if any(term in name for term in ("合理性审查", "合理性审核", "大纲审查", "质量审查", "指导书")):
        return False
    return "大纲" in name or any("大纲" in part for part in path.relative_to(ROOT).parts[:-1])


def find_all_syllabus_files():
    return sorted(
        (path for path in ROOT.rglob("*") if is_actual_syllabus(path)),
        key=lambda path: str(path.relative_to(ROOT)).lower(),
    )


def parse_requirements(doc: Document):
    requirements = []
    indicators = []
    req_pattern = re.compile(r"^(\d{1,2})\.([^：]+)：(.+)$")
    indicator_pattern = re.compile(r"^(\d{1,2}\.\d+)(.+)$")

    for paragraph in doc.paragraphs:
        text = plain(paragraph.text)
        if not text:
            continue
        indicator_match = indicator_pattern.match(text)
        if indicator_match:
            code, desc = indicator_match.groups()
            req_code = code.split(".")[0]
            indicators.append(
                {
                    "id": f"ip-{code.replace('.', '-')}",
                    "requirementId": f"gr-{req_code}",
                    "code": code,
                    "desc": desc.rstrip("；;。"),
                    "weight": 1,
                    "threshold": THRESHOLD,
                    "participatesInAttainment": req_code != "0",
                    "source": "培养方案第二部分",
                }
            )
            continue
        requirement_match = req_pattern.match(text)
        if requirement_match:
            code, name, desc = requirement_match.groups()
            requirements.append(
                {
                    "id": f"gr-{code}",
                    "planVersionId": "p2022",
                    "code": code,
                    "name": name,
                    "desc": desc.rstrip("。"),
                    "threshold": THRESHOLD,
                    "weight": 1,
                    "requirementType": "校本育人要求" if code == "0" else "认证毕业要求",
                    "participatesInAttainment": code != "0",
                    "source": "培养方案第二部分",
                }
            )

    if not any(item["requirementId"] == "gr-0" for item in indicators):
        indicators.insert(
            0,
            {
                "id": "ip-0",
                "requirementId": "gr-0",
                "code": "0",
                "desc": "思想品德校本要求",
                "weight": 1,
                "threshold": THRESHOLD,
                "participatesInAttainment": False,
                "source": "培养方案实现矩阵",
            },
        )
    return requirements, indicators


def parse_catalog(doc: Document):
    rows = []
    for table_index in (2, 3, 4, 5):
        table = doc.tables[table_index]
        for row_index, row in enumerate(table.rows[2:], start=2):
            cells = [plain(cell.text) for cell in row.cells]
            if len(cells) < 7:
                continue
            code = cells[3]
            name = cells[4]
            has_course_code = bool(re.match(r"^\d{8}", code))
            is_code_missing_course = (
                table_index in (2, 3, 4)
                and not code
                and bool(numeric_text(cells[5]))
                and bool(name)
            )
            if (
                (not has_course_code and not is_code_missing_course)
                or not name
                or name in {"小计", "合计"}
            ):
                continue
            nature = plain(cells[2])
            requirement_type = course_requirement_type(nature)
            selection_rule = cells[20]
            if table_index == 5 and re.search(r"2\s*选\s*1", selection_rule):
                requirement_type = "选修课"
            source_notes = " ".join(dict.fromkeys(item for item in cells[6:] if item))
            selection_type = course_selection_type(requirement_type, name, selection_rule, source_notes)
            duration_unit = "周" if table_index == 5 else "学时"
            semester_loads = [
                {
                    "semester": semester,
                    "value": numeric_text(cells[10 + semester]),
                    "unit": duration_unit,
                }
                for semester in range(1, 9)
                if numeric_text(cells[10 + semester])
            ]
            hours = numeric_text(cells[6])
            if not hours and semester_loads:
                hours_value = sum(float(item["value"]) for item in semester_loads)
                hours = str(int(hours_value)) if hours_value.is_integer() else str(hours_value)
            merged_selection_note = requirement_type == "选修课" and cells[6] and not numeric_text(cells[6])
            rows.append(
                {
                    "planVersionId": "p2022",
                    "code": code.rstrip("-") if has_course_code else "",
                    "name": name.replace("*", "").strip(),
                    "credits": numeric_text(cells[5]),
                    "hours": hours,
                    "durationUnit": duration_unit,
                    "teachingAllocation": {
                        "lecture": numeric_text(cells[7]),
                        "experiment": numeric_text(cells[8]),
                        "computer": numeric_text(cells[9]),
                        "practice": numeric_text(cells[10]),
                    },
                    "semesterLoads": semester_loads,
                    "offeredSemesters": [item["semester"] for item in semester_loads],
                    "assessmentMethod": cells[19],
                    "remarks": selection_rule or ("按培养方案选修要求执行" if merged_selection_note else ""),
                    "category": " / ".join(dict.fromkeys(item for item in cells[:2] if item)),
                    "nature": nature,
                    "requirementType": requirement_type,
                    "selectionType": selection_type,
                    "selectionRule": selection_rule or ("限选课" if selection_type == "限选" else ""),
                    "selectionGroupId": (
                        f"sg-{table_index}-{clean(selection_rule)}" if selection_type == "二选一" else ""
                    ),
                    "participatesInAttainment": selection_participates(requirement_type, selection_type),
                    "tableIndex": table_index,
                    "sourceRow": row_index,
                }
            )
    rows.append(
        {
            "planVersionId": "p2022",
            "code": "SECOND-CLASS",
            "name": "第二课堂",
            "credits": "6",
            "hours": "",
            "durationUnit": "学分",
            "teachingAllocation": {"lecture": "", "experiment": "", "computer": "", "practice": ""},
            "semesterLoads": [],
            "offeredSemesters": [],
            "assessmentMethod": "认定",
            "remarks": "学生应至少完成6学分，按第二课堂成绩单制度认定",
            "category": "第二课堂学分",
            "nature": "选 修 课",
            "requirementType": "选修课",
            "selectionType": "任选",
            "selectionRule": "",
            "selectionGroupId": "",
            "participatesInAttainment": False,
            "tableIndex": 5,
            "sourceRow": 17,
        }
    )
    return rows


def apply_credit_workbook_course_overrides(catalog, workbook_path: Path = CREDIT_WORKBOOK_PATH):
    workbook = load_workbook(workbook_path, data_only=True, read_only=True)
    try:
        worksheet = workbook["综合实践"]
        military_row = next(
            row_index
            for row_index in range(3, worksheet.max_row + 1)
            if plain(str(worksheet.cell(row_index, 5).value or "")) == "军事技能"
        )
        revised_credits = worksheet.cell(military_row, 6).value
        revised_weeks = worksheet.cell(military_row, 7).value
    finally:
        workbook.close()

    military_course = next(item for item in catalog if clean(item.get("name")) == "军事技能")
    military_course["credits"] = numeric_text(str(revised_credits))
    military_course["hours"] = numeric_text(str(revised_weeks))
    military_course["creditRevisionSource"] = f"{workbook_path.name} / 综合实践!F{military_row}"


def parse_word_credit_summary(doc: Document):
    table = doc.tables[7]

    def number(value):
        text = numeric_text(value)
        if not text:
            return 0
        parsed = float(text)
        return int(parsed) if parsed.is_integer() else parsed

    categories = []
    for row in table.rows[2:-2]:
        cells = [plain(cell.text) for cell in row.cells]
        if len(cells) < 7 or not cells[0]:
            continue
        categories.append(
            {
                "name": cells[0],
                "theoryRequired": number(cells[1]),
                "theoryElective": number(cells[2]),
                "practiceRequired": number(cells[3]),
                "practiceElective": number(cells[4]),
                "subtotal": number(cells[5]),
                "ratio": cells[6],
            }
        )

    total_cells = [plain(cell.text) for cell in table.rows[-2].cells]
    theory_required = number(total_cells[1])
    theory_elective = number(total_cells[2])
    practice_required = number(total_cells[3])
    practice_elective = number(total_cells[4])
    total_credits = number(total_cells[5])
    return {
        "source": "培养方案第八部分学分结构表",
        "totalCredits": total_credits,
        "requiredCredits": theory_required + practice_required,
        "minimumElectiveCredits": theory_elective + practice_elective,
        "theoryRequiredCredits": theory_required,
        "theoryElectiveCredits": theory_elective,
        "practiceRequiredCredits": practice_required,
        "practiceElectiveCredits": practice_elective,
        "categories": categories,
    }


def parse_credit_summary(doc: Document, workbook_path: Path = CREDIT_WORKBOOK_PATH):
    if not workbook_path.exists():
        raise RuntimeError(
            f"缺少2025修订学分计算表：{workbook_path}。为避免回退到Word旧口径181学分，已停止导入。"
        )

    def number(value):
        if value in (None, ""):
            return 0
        parsed = float(value)
        return int(parsed) if parsed.is_integer() else parsed

    def ratio_text(value):
        if value in (None, ""):
            return ""
        if isinstance(value, (int, float)):
            return f"{float(value):.2%}"
        return plain(str(value))

    workbook = load_workbook(workbook_path, data_only=True, read_only=True)
    try:
        if CREDIT_WORKSHEET_NAME not in workbook.sheetnames:
            raise RuntimeError(f"学分计算表缺少工作表：{CREDIT_WORKSHEET_NAME}")
        worksheet = workbook[CREDIT_WORKSHEET_NAME]
        categories = []
        for row_index in range(3, 9):
            categories.append(
                {
                    "name": plain(str(worksheet.cell(row_index, 1).value or "")),
                    "theoryRequired": number(worksheet.cell(row_index, 2).value),
                    "theoryElective": number(worksheet.cell(row_index, 3).value),
                    "practiceRequired": number(worksheet.cell(row_index, 4).value),
                    "practiceElective": number(worksheet.cell(row_index, 5).value),
                    "subtotal": number(worksheet.cell(row_index, 6).value),
                    "ratio": ratio_text(worksheet.cell(row_index, 7).value),
                    "sourceRow": row_index,
                }
            )

        theory_required = number(worksheet["B9"].value)
        theory_elective = number(worksheet["C9"].value)
        practice_required = number(worksheet["D9"].value)
        practice_elective = number(worksheet["E9"].value)
        total_credits = number(worksheet["F9"].value)
    finally:
        workbook.close()

    category_total = round(sum(item["subtotal"] for item in categories), 6)
    component_total = round(
        theory_required + theory_elective + practice_required + practice_elective,
        6,
    )
    if abs(total_credits - category_total) > 1e-6 or abs(total_credits - component_total) > 1e-6:
        raise RuntimeError(
            f"课程体系学分结构表校验失败：F9={total_credits}，分类合计={category_total}，分项合计={component_total}"
        )

    formula_workbook = load_workbook(workbook_path, data_only=False, read_only=True)
    try:
        total_formula = formula_workbook[CREDIT_WORKSHEET_NAME]["F9"].value
    finally:
        formula_workbook.close()

    legacy_summary = parse_word_credit_summary(doc)
    legacy_categories = {item["name"]: item for item in legacy_summary["categories"]}
    category_adjustments = []
    for item in categories:
        legacy_item = legacy_categories.get(item["name"], {})
        legacy_subtotal = number(legacy_item.get("subtotal", 0))
        category_adjustments.append(
            {
                "name": item["name"],
                "legacyCredits": legacy_subtotal,
                "revisedCredits": item["subtotal"],
                "difference": round(item["subtotal"] - legacy_subtotal, 6),
            }
        )

    return {
        "source": f"{workbook_path.name} / {CREDIT_WORKSHEET_NAME}",
        "sourcePath": str(workbook_path.relative_to(ROOT)),
        "sourceCell": "F9",
        "formula": total_formula,
        "totalCredits": total_credits,
        "requiredCredits": theory_required + practice_required,
        "minimumElectiveCredits": theory_elective + practice_elective,
        "theoryRequiredCredits": theory_required,
        "theoryElectiveCredits": theory_elective,
        "practiceRequiredCredits": practice_required,
        "practiceElectiveCredits": practice_elective,
        "categories": categories,
        "legacyWordTotalCredits": legacy_summary["totalCredits"],
        "revisionDifference": total_credits - legacy_summary["totalCredits"],
        "categoryAdjustments": category_adjustments,
    }


def parse_matrix(doc: Document, indicators, catalog):
    table = doc.tables[1]
    indicator_by_code = {item["code"]: item for item in indicators}
    header_codes = []
    for cell in table.rows[1].cells[2:-1]:
        text = clean(cell.text)
        match = INDICATOR_RE.search(text)
        header_codes.append(match.group(1) if match else "0" if text.startswith("0") else "")

    catalog_by_normal = defaultdict(list)
    for row in catalog:
        catalog_by_normal[normalize_name(row["name"])].append(row)

    courses = []
    matrix = []
    for row in table.rows[2:]:
        cells = [plain(cell.text) for cell in row.cells]
        if not cells or clean(cells[0]) == "合计":
            break
        sequence, name = cells[0], cells[1]
        if not sequence.isdigit() or not name:
            continue
        canonical = normalize_name(name)
        catalog_matches = catalog_by_normal.get(canonical, [])
        code = "/".join(dict.fromkeys(item["code"] for item in catalog_matches))
        course_id = f"co-{int(sequence):03d}"
        requirement_types = {item["requirementType"] for item in catalog_matches}
        requirement_type = "选修课" if requirement_types == {"选修课"} else "必修课"
        selection_types = {item.get("selectionType", "任选") for item in catalog_matches}
        selection_type = (
            "必修"
            if requirement_type == "必修课"
            else "二选一" if "二选一" in selection_types
            else "限选" if "限选" in selection_types
            else "任选"
        )
        # The published curriculum support matrix is authoritative. Every course
        # listed in it participates, regardless of its required/elective nature.
        participates = True
        course = {
                "id": course_id,
                "planVersionId": "p2022",
                "sequence": int(sequence),
                "code": code or f"MATRIX-{int(sequence):02d}",
                "name": name,
                "canonicalName": canonical,
                "credits": "/".join(dict.fromkeys(item["credits"] for item in catalog_matches)),
                "hours": "/".join(dict.fromkeys(item["hours"] for item in catalog_matches)),
                "category": "/".join(dict.fromkeys(item["category"] for item in catalog_matches)),
                "nature": "/".join(dict.fromkeys(item["nature"] for item in catalog_matches)),
                "requirementType": requirement_type,
                "selectionType": selection_type,
                "selectionRule": "/".join(
                    dict.fromkeys(item.get("selectionRule", "") for item in catalog_matches if item.get("selectionRule"))
                ),
                "selectionGroupId": next(
                    (item.get("selectionGroupId", "") for item in catalog_matches if item.get("selectionGroupId")),
                    "",
                ),
                "selectionOptions": [item["name"] for item in catalog_matches] if selection_type == "二选一" else [],
                "participatesInAttainment": participates,
                "offeredSemesters": sorted(
                    {semester for item in catalog_matches for semester in item.get("offeredSemesters", [])}
                ),
                "inSupportMatrix": True,
                "source": "培养方案毕业要求实现矩阵",
            }
        courses.append(course)
        for column_index, level in enumerate(cells[2:-1]):
            level = clean(level).upper()
            code_key = header_codes[column_index] if column_index < len(header_codes) else ""
            if level not in LEVEL_WEIGHTS or code_key not in indicator_by_code:
                continue
            matrix.append(
                {
                    "id": f"sm-{course_id}-{code_key.replace('.', '-')}",
                    "planVersionId": "p2022",
                    "courseId": course_id,
                    "indicatorId": indicator_by_code[code_key]["id"],
                    "indicatorCode": code_key,
                    "level": level,
                    "weight": LEVEL_WEIGHTS[level],
                    "participatesInAttainment": code_key != "0",
                    "exclusionReason": "",
                    "source": "培养方案毕业要求实现矩阵",
                }
            )
    return courses, matrix


def table_value(table, label: str) -> str:
    for row in table.rows:
        cells = [plain(cell.text) for cell in row.cells]
        for index, value in enumerate(cells[:-1]):
            if clean(value) == clean(label):
                for candidate in cells[index + 1 :]:
                    if candidate and clean(candidate) != clean(label):
                        return candidate
    return ""


def parse_objective_paragraphs(doc: Document):
    results = {}
    pattern = re.compile(r"^课程\s*目标\s*(\d+)[^：:]*[：:]?\s*(.+)$")
    for paragraph in doc.paragraphs:
        text = plain(paragraph.text)
        match = pattern.match(text)
        if match:
            number, desc = match.groups()
            if len(desc) > 8:
                results[int(number)] = desc.rstrip("；;")
    return results


def parse_mapping_tables(doc: Document):
    mappings = defaultdict(set)
    target_rows = set()
    for table in doc.tables:
        rows = [[plain(cell.text) for cell in row.cells] for row in table.rows]
        if not rows:
            continue
        header = "|".join(rows[0])
        if "课程目标" in clean(header) and "指标点" in clean(header):
            for cells in rows[1:]:
                targets = [int(value) for cell in cells for value in re.findall(r"课程\s*目标\s*(\d+)", cell)]
                codes = [code for cell in cells for code in INDICATOR_RE.findall(clean(cell))]
                for target in targets:
                    target_rows.add(target)
                    mappings[target].update(codes)
        elif clean(rows[0][0]).startswith("毕业要求") and "指标点" in clean(header) and "支撑" in clean(header):
            for cells in rows[1:]:
                codes = [code for cell in cells for code in INDICATOR_RE.findall(clean(cell))]
                targets = [int(value) for cell in cells for value in re.findall(r"课程\s*目标\s*(\d+)", cell)]
                for target in targets:
                    target_rows.add(target)
                    mappings[target].update(codes)
        elif "课程目标" in clean(header) and "毕业要求" in clean(header):
            for cells in rows[1:]:
                match = re.search(r"课程\s*目标\s*(\d+)", "|".join(cells))
                if match:
                    target_rows.add(int(match.group(1)))
    return mappings, target_rows


def parse_assessment_table(doc: Document):
    items = []
    objective_weights = {}
    for table in doc.tables:
        rows = [[plain(cell.text) for cell in row.cells] for row in table.rows]
        if not rows:
            continue
        header = clean("|".join(rows[0]))
        if "课程目标权重" not in header or "考核方式权重" not in header:
            continue
        current_target = None
        for cells in rows[1:]:
            joined = "|".join(cells)
            match = re.search(r"课程\s*目标\s*(\d+)", joined)
            if match:
                current_target = int(match.group(1))
            if current_target is None or len(cells) < 5:
                continue
            try:
                target_weight = float(clean(cells[1]))
            except ValueError:
                target_weight = objective_weights.get(current_target, 0)
            method = plain(cells[3])
            try:
                method_weight = float(clean(cells[4]))
            except ValueError:
                method_weight = 0
            if target_weight > 0:
                objective_weights[current_target] = target_weight
            if method and method_weight > 0 and "总评成绩" not in method:
                items.append(
                    {
                        "targetNo": current_target,
                        "name": method,
                        "content": plain(cells[2]),
                        "weight": method_weight,
                    }
                )
        break
    return items, objective_weights


def match_course(courses, code: str, name: str):
    normalized = normalize_name(name)
    for course in courses:
        codes = course.get("code", "").split("/")
        if code and code in codes:
            return course
    for course in courses:
        if course["canonicalName"] == normalized:
            return course
    candidates = [
        course
        for course in courses
        if len(normalized) >= 4
        and (normalized in course["canonicalName"] or course["canonicalName"] in normalized)
    ]
    return max(candidates, key=lambda item: len(item["canonicalName"]), default=None)


def parse_syllabi(syllabus_files, courses, indicators):
    indicator_by_code = {item["code"]: item for item in indicators}
    syllabi = []
    objectives = []
    objective_mappings = []
    assessment_items = []

    files = sorted(
        (path for path in syllabus_files if path.suffix.lower() == ".docx"),
        key=lambda path: str(path.relative_to(ROOT)).lower(),
    )
    for syllabus_index, path in enumerate(files, start=1):
        try:
            doc = Document(path)
        except Exception:
            continue
        if not doc.tables:
            continue
        basic = doc.tables[0]
        code = table_value(basic, "课程编号")
        name = table_value(basic, "课程名称") or re.sub(r"^\d+\..*?-", "", path.stem)
        syllabus_nature = table_value(basic, "课程性质")
        course = match_course(courses, code, name)
        if course is None:
            course = match_course_from_path(path, ROOT, courses)
            if course:
                name = course["name"]
        if course is None:
            requirement_type = course_requirement_type(syllabus_nature)
            course = {
                "id": f"co-extra-{syllabus_index:03d}",
                "planVersionId": "p2022",
                "sequence": 100 + syllabus_index,
                "code": code or f"SYL-{syllabus_index:03d}",
                "name": name,
                "canonicalName": normalize_name(name),
                "credits": table_value(basic, "学分"),
                "hours": table_value(basic, "总学时"),
                "category": syllabus_nature,
                "nature": syllabus_nature,
                "requirementType": requirement_type,
                "selectionType": "必修" if requirement_type == "必修课" else "任选",
                "selectionRule": "",
                "selectionGroupId": "",
                "participatesInAttainment": requirement_type == "必修课",
                "offeredSemesters": [],
                "inSupportMatrix": False,
                "source": path.relative_to(ROOT).parts[0],
            }
            courses.append(course)
        if not course_participates(course):
            continue

        syllabus_id = f"sy-{syllabus_index:03d}"
        descriptions = parse_objective_paragraphs(doc)
        mappings, target_rows = parse_mapping_tables(doc)
        items, objective_weights = parse_assessment_table(doc)
        target_numbers = sorted(set(descriptions) | set(mappings) | target_rows | set(objective_weights))
        if not target_numbers:
            target_numbers = [1]

        syllabus = {
            "id": syllabus_id,
            "planVersionId": "p2022",
            "courseId": course["id"],
            "courseCode": code or course["code"],
            "courseName": name,
            "hours": table_value(basic, "总学时") or course.get("hours", ""),
            "practiceHours": table_value(basic, "实验/上机学时") or table_value(basic, "实践学时"),
            "credits": table_value(basic, "学分") or course.get("credits", ""),
            "examType": table_value(basic, "考试/考查"),
            "nature": syllabus_nature,
            "requirementType": course.get("requirementType", "必修课"),
            "applicableMajor": table_value(basic, "适用专业"),
            "unit": table_value(basic, "承担单位"),
            "prerequisites": table_value(basic, "先修课程"),
            "fileName": path.name,
            "path": str(path.relative_to(ROOT)),
            "objectiveCount": len(target_numbers),
            "assessmentItemCount": len(items),
            "sourceStatus": "已解析",
        }
        syllabi.append(syllabus)

        raw_weight_total = sum(objective_weights.get(number, 0) for number in target_numbers)
        for number in target_numbers:
            objective_id = f"obj-{syllabus_index:03d}-{number}"
            weight = objective_weights.get(number, 0)
            if raw_weight_total <= 0:
                weight = 1 / len(target_numbers)
            elif abs(raw_weight_total - 1) > 0.01:
                weight /= raw_weight_total
            objective = {
                "id": objective_id,
                "planVersionId": "p2022",
                "courseId": course["id"],
                "syllabusId": syllabus_id,
                "code": f"CO{number}",
                "number": number,
                "desc": descriptions.get(number, f"课程目标{number}（原大纲未提供可独立提取的文字描述）"),
                "weight": round(weight, 4),
                "threshold": THRESHOLD,
                "source": path.name,
            }
            objectives.append(objective)
            for code_key in sorted(mappings.get(number, set())):
                indicator = indicator_by_code.get(code_key)
                if indicator:
                    objective_mappings.append(
                        {
                            "id": f"om-{objective_id}-{code_key.replace('.', '-')}",
                            "objectiveId": objective_id,
                            "indicatorId": indicator["id"],
                            "indicatorCode": code_key,
                            "source": path.name,
                        }
                    )
            for item_index, item in enumerate((row for row in items if row["targetNo"] == number), start=1):
                assessment_items.append(
                    {
                        "id": f"ai-{syllabus_index:03d}-{number}-{item_index}",
                        "objectiveId": objective_id,
                        "courseId": course["id"],
                        "name": item["name"],
                        "content": item["content"],
                        "weight": item["weight"],
                        "source": path.name,
                    }
                )
    return syllabi, objectives, objective_mappings, assessment_items


def candidate_evaluation_files(evaluation_dir: Path):
    terms = ("年级用表", "课程目标评价", "达成情况分析表")
    return sorted(path for path in evaluation_dir.rglob("*.pdf") if any(term in path.name for term in terms))


def match_course_from_path(path: Path, stop_root: Path, courses):
    for parent in path.parents:
        if parent == stop_root.parent:
            break
        candidate = normalize_name(parent.name)
        variants = {candidate}
        if candidate.endswith("1"):
            variants.add(f"{candidate[:-1]}I")
        if candidate.endswith("2"):
            variants.add(f"{candidate[:-1]}II")
        matches = [item for item in courses if item["canonicalName"] in variants]
        if matches:
            return matches[0]
        matches = [
            item
            for item in courses
            if len(candidate) >= 4
            and (candidate in item["canonicalName"] or item["canonicalName"] in candidate)
        ]
        if matches:
            return max(matches, key=lambda item: len(item["canonicalName"]))
    return None


def add_evaluation_courses(evaluation_dir: Path, courses, catalog):
    material_root = next(
        (
            path
            for path in evaluation_dir.iterdir()
            if path.is_dir() and "课程目标达成情况评价" in path.name
        ),
        None,
    )
    if not material_root:
        return
    catalog_by_name = {normalize_name(item["name"]): item for item in catalog}
    for index, folder in enumerate(sorted(path for path in material_root.iterdir() if path.is_dir()), start=1):
        matched = match_course_from_path(folder / "placeholder.file", evaluation_dir, courses)
        if matched:
            continue
        name = re.sub(r"^\d+\.\s*", "", folder.name).strip()
        canonical = normalize_name(name)
        catalog_item = catalog_by_name.get(canonical)
        requirement_type = catalog_item["requirementType"] if catalog_item else "必修课"
        selection_type = catalog_item.get("selectionType", "必修" if requirement_type == "必修课" else "任选") if catalog_item else "必修"
        courses.append(
            {
                "id": f"co-eval-{index:03d}",
                "planVersionId": "p2022",
                "sequence": 200 + index,
                "code": catalog_item["code"] if catalog_item else f"EVAL-{index:03d}",
                "name": catalog_item["name"] if catalog_item else name,
                "canonicalName": normalize_name(catalog_item["name"] if catalog_item else name),
                "credits": catalog_item["credits"] if catalog_item else "",
                "hours": catalog_item["hours"] if catalog_item else "",
                "category": catalog_item["category"] if catalog_item else "课程评价资料课程",
                "nature": catalog_item["nature"] if catalog_item else "",
                "requirementType": requirement_type,
                "selectionType": selection_type,
                "selectionRule": catalog_item.get("selectionRule", "") if catalog_item else "",
                "selectionGroupId": catalog_item.get("selectionGroupId", "") if catalog_item else "",
                "participatesInAttainment": selection_participates(requirement_type, selection_type),
                "offeredSemesters": catalog_item.get("offeredSemesters", []) if catalog_item else [],
                "inSupportMatrix": False,
                "source": "2024-2025课程评价资料目录",
            }
        )


def syllabus_course_name(path: Path):
    skip_terms = ("大纲", "材料", "档案", "附件", "近三年", "本年度", "原始")
    for parent in path.parents:
        if parent == ROOT:
            break
        name = re.sub(r"^\d+[.．、-]\s*", "", parent.name).strip()
        if not name or any(term in name for term in skip_terms):
            continue
        return name
    return re.sub(r"^\d+[.．、-]\s*", "", path.stem).strip()


def add_syllabus_courses(syllabus_files, courses, catalog):
    catalog_by_name = {normalize_name(item["name"]): item for item in catalog}
    next_index = 1
    for path in syllabus_files:
        if match_course_from_path(path, ROOT, courses):
            continue
        name = syllabus_course_name(path)
        canonical = normalize_name(name)
        matched = match_course(courses, "", name)
        if matched:
            continue
        catalog_item = catalog_by_name.get(canonical)
        requirement_type = catalog_item["requirementType"] if catalog_item else "必修课"
        selection_type = catalog_item.get("selectionType", "必修" if requirement_type == "必修课" else "任选") if catalog_item else "必修"
        courses.append(
            {
                "id": f"co-syllabus-{next_index:03d}",
                "planVersionId": "p2022",
                "sequence": 300 + next_index,
                "code": catalog_item["code"] if catalog_item else f"SYL-ALL-{next_index:03d}",
                "name": catalog_item["name"] if catalog_item else name,
                "canonicalName": normalize_name(catalog_item["name"] if catalog_item else name),
                "credits": catalog_item["credits"] if catalog_item else "",
                "hours": catalog_item["hours"] if catalog_item else "",
                "category": catalog_item["category"] if catalog_item else "课程大纲归档课程",
                "nature": catalog_item["nature"] if catalog_item else "",
                "requirementType": requirement_type,
                "selectionType": selection_type,
                "selectionRule": catalog_item.get("selectionRule", "") if catalog_item else "",
                "selectionGroupId": catalog_item.get("selectionGroupId", "") if catalog_item else "",
                "participatesInAttainment": selection_participates(requirement_type, selection_type),
                "offeredSemesters": catalog_item.get("offeredSemesters", []) if catalog_item else [],
                "inSupportMatrix": False,
                "source": "工作目录课程大纲",
            }
        )
        next_index += 1


def extract_pdf_text(path: Path) -> str:
    try:
        reader = PdfReader(path)
        return "\n".join((page.extract_text() or "") for page in reader.pages[:4])
    except Exception:
        return ""


def infer_cohort_year(text: str, path: Path):
    combined = f"{path}\n{text}"
    years = []
    patterns = (
        r"(?:机自|控工|年级)\s*(?:20)?(2[0-9])",
        r"(20(?:2[0-9]))\s*级",
    )
    for pattern in patterns:
        for match in re.finditer(pattern, combined):
            value = match.group(1)
            year = int(value) if len(value) == 4 else int(f"20{value}")
            if 2020 <= year <= 2029:
                years.append(year)
    if not years:
        return None
    counts = Counter(years)
    return max(counts, key=lambda year: (counts[year], year))


def indicator_values_from_table(table):
    rows = [[clean(cell) for cell in row] for row in table]
    if not rows:
        return {}
    joined_table = "|".join("|".join(row) for row in rows)
    values = {}

    if "对指标点" in joined_table or "达成情况评价值" in joined_table:
        for row_index, row in enumerate(rows):
            positions = []
            for column_index, cell in enumerate(row):
                match = INDICATOR_RE.search(cell)
                if match:
                    positions.append((column_index, match.group(1)))
            if not positions:
                continue
            for next_row in rows[row_index + 1 : min(row_index + 4, len(rows))]:
                if not any(term in "|".join(next_row) for term in ("评价值", "达成")):
                    continue
                for column_index, code in positions:
                    if column_index >= len(next_row):
                        continue
                    try:
                        value = float(next_row[column_index])
                    except ValueError:
                        continue
                    if 0 <= value <= 1:
                        values[code] = value

        for row in rows:
            codes = [match.group(1) for cell in row for match in INDICATOR_RE.finditer(cell)]
            decimals = []
            for cell in row:
                if re.fullmatch(r"(?:0\.\d{1,4}|1(?:\.0+)?)", cell):
                    decimals.append(float(cell))
            if len(codes) == 1 and decimals:
                values.setdefault(codes[0], decimals[-1])
    return values


def calculated_indicator_values_from_table(table):
    rows = [[clean(cell) for cell in row] for row in table]
    if not rows:
        return {}
    header_index = next(
        (
            index
            for index, row in enumerate(rows[:4])
            if "课程目标" in "|".join(row)
            and "考核方式" in "|".join(row)
            and "得分率" in "|".join(row)
        ),
        None,
    )
    if header_index is None:
        return {}
    header = rows[header_index]
    method_index = next((i for i, cell in enumerate(header) if "考核方式" in cell), None)
    rate_index = next((i for i, cell in enumerate(header) if "得分率" in cell), None)
    if method_index is None or rate_index is None or method_index >= rate_index:
        return {}

    current_code = None
    totals = defaultdict(float)
    weights = defaultdict(float)
    for row in rows[header_index + 1 :]:
        for cell in row:
            if "指标点" not in cell:
                continue
            match = INDICATOR_RE.search(cell)
            if match:
                current_code = match.group(1)
                break
        if current_code is None or rate_index >= len(row):
            continue
        try:
            rate = float(row[rate_index])
        except ValueError:
            continue
        assessment_weight = None
        for cell in row[method_index + 1 : rate_index]:
            try:
                candidate = float(cell)
            except ValueError:
                continue
            if 0 < candidate <= 1:
                assessment_weight = candidate
                break
        if assessment_weight is None or not 0 <= rate <= 1:
            continue
        totals[current_code] += assessment_weight * rate
        weights[current_code] += assessment_weight
    return {
        code: round(totals[code] / weight, 4)
        for code, weight in weights.items()
        if weight > 0
    }


def parse_attainment_records(evaluation_dir: Path, courses):
    records = []
    diagnostics = []
    for file_index, path in enumerate(candidate_evaluation_files(evaluation_dir), start=1):
        text = extract_pdf_text(path)
        cohort_year = infer_cohort_year(text, path)
        reported_values = {}
        calculated_values = {}
        try:
            with pdfplumber.open(path) as pdf:
                for page in pdf.pages:
                    for table in page.extract_tables():
                        reported_values.update(indicator_values_from_table(table))
                        calculated_values.update(calculated_indicator_values_from_table(table))
        except Exception as error:
            diagnostics.append({"path": str(path.relative_to(ROOT)), "error": str(error)})
            continue

        course = match_course_from_path(path, evaluation_dir, courses)
        if not course:
            diagnostics.append({"path": str(path.relative_to(ROOT)), "error": "未匹配培养方案课程"})
            continue
        if not course_participates(course):
            continue
        values = {**reported_values, **calculated_values}
        for code, value in sorted(values.items()):
            reported_value = reported_values.get(code)
            discrepancy = (
                round(abs(value - reported_value), 4)
                if reported_value is not None and code in calculated_values
                else 0
            )
            records.append(
                {
                    "id": f"ar-{file_index:03d}-{code.replace('.', '-')}",
                    "planVersionId": "p2022",
                    "courseId": course["id"],
                    "indicatorCode": code,
                    "indicatorId": f"ip-{code.replace('.', '-')}",
                    "cohortYear": cohort_year,
                    "academicYear": "2024-2025",
                    "value": round(value, 4),
                    "reportedValue": reported_value,
                    "calculationMethod": (
                        "依据考核方式权重与得分率重算"
                        if code in calculated_values
                        else "采用评价表汇总值"
                    ),
                    "qualityFlag": "汇总值差异待复核" if discrepancy > 0.03 else "一致",
                    "discrepancy": discrepancy,
                    "sourceName": path.name,
                    "sourcePath": str(path.relative_to(ROOT)),
                    "sourceType": "课程目标达成评价表",
                    "scope": "年级/班级实际评价",
                }
            )
        if not values:
            diagnostics.append({"path": str(path.relative_to(ROOT)), "error": "未识别指标点达成值"})
    return records, diagnostics


def build_evaluation_matrix(
    support_matrix,
    attainment_records,
    courses,
    grade_start=2022,
    grade_end=2025,
):
    """Create a calculation-only matrix without changing the curriculum support matrix."""
    course_by_id = {item["id"]: item for item in courses}
    recorded_pairs = {
        (item.get("courseId"), item.get("indicatorId"))
        for item in attainment_records
        if (
            item.get("courseId")
            and item.get("indicatorId")
            and isinstance(item.get("cohortYear"), int)
            and grade_start <= item.get("cohortYear") <= grade_end
        )
    }
    links_by_indicator = defaultdict(list)
    for link in support_matrix:
        course = course_by_id.get(link.get("courseId"))
        if (
            not course
            or link.get("participatesInAttainment") is False
            or str(link.get("indicatorCode")) == "0"
            or course.get("participatesInAttainment") is False
        ):
            continue
        links_by_indicator[link["indicatorId"]].append(link)

    rows = []
    for indicator_id, links in sorted(
        links_by_indicator.items(),
        key=lambda item: str(item[1][0].get("indicatorCode", "")),
    ):
        links = sorted(
            links,
            key=lambda link: (
                -float(link.get("weight", 0)),
                int(course_by_id[link["courseId"]].get("sequence", 9999)),
            ),
        )
        selected_links = [
            link
            for link in links
            if (link.get("courseId"), indicator_id) in recorded_pairs
        ]
        default_reason = "已有课程评价记录"
        if not selected_links and links:
            selected_links = [links[0]]
            default_reason = "暂无评价记录，预选最高支撑强度课程"
        selected_ids = {link["id"] for link in selected_links}
        selected_weight = round(1 / len(selected_links), 4) if selected_links else 0
        for link in links:
            selected = link["id"] in selected_ids
            rows.append(
                {
                    "id": f"em-{link['id']}",
                    "planVersionId": link["planVersionId"],
                    "supportMatrixId": link["id"],
                    "courseId": link["courseId"],
                    "indicatorId": link["indicatorId"],
                    "indicatorCode": link["indicatorCode"],
                    "selected": selected,
                    "weight": selected_weight if selected else 0,
                    "source": "系统初始建议",
                    "defaultReason": default_reason if selected else "未纳入初始评价范围",
                    "configuredByUserId": "",
                    "configuredAt": "",
                }
            )
    return rows


def classify_material(path: Path) -> str:
    name = clean(path.name).lower()
    suffix = path.suffix.lower()
    engineering_suffixes = {
        ".sldprt",
        ".sldasm",
        ".slddrw",
        ".step",
        ".stp",
        ".dwg",
        ".prt",
        ".x_t",
        ".wbpj",
        ".scdoc",
        ".gxw",
        ".gx3",
    }
    if suffix in engineering_suffixes:
        return "学生作品/工程文件"
    if any(term in name for term in ("审查表", "合理性审查", "质量审查")):
        return "审核审查材料"
    if any(term in name for term in ("持续改进", "附件4", "附件5", "改进措施")):
        return "持续改进材料"
    if any(term in name for term in ("课程目标评价", "课程目标达成", "年级用表", "达成情况分析")):
        return "达成评价表"
    if "大纲" in name:
        return "课程大纲"
    if any(term in name for term in ("试卷", "命题", "参考答案", "评分标准", "考场记录")):
        return "课程考核材料"
    if any(term in name for term in ("作业", "实验报告", "随堂测验", "形成性", "学生样本")):
        return "学生学习成果"
    if any(term in name for term in ("教案", "教学日历", "教学设计")):
        return "教学过程材料"
    if "目录" in name:
        return "材料目录"
    return "其他支撑材料"


def archive_item_code(path: Path) -> str:
    match = re.match(r"^(\d+)", path.name.strip())
    return match.group(1) if match else ""


def archive_material_type(path: Path, course) -> str:
    code = archive_item_code(path)
    items = PRACTICE_ARCHIVE_ITEMS if course and course.get("archiveType") == "实践环节" else THEORY_ARCHIVE_ITEMS
    expected = {item_code: material_type for item_code, _, material_type in items}
    material_type = expected.get(code, classify_material(path))
    return classify_material(path) if material_type == "学生成果文件夹" and path.is_file() else material_type


def is_student_sample_root(path: Path) -> bool:
    name = clean(path.name)
    return "样本" in name or any(term in name for term in STUDENT_SAMPLE_TERMS)


def matched_student_name(folder_name: str) -> str | None:
    name = folder_name.strip()
    patterns = (
        r"^\d{10}\+([\u4e00-\u9fff]{2,4})\+",
        r"^\d{10}\s+([\u4e00-\u9fff]{2,4})(?:\s|$)",
        r"^\d{10}([\u4e00-\u9fff]{2,4})(?:机自|测控|车辆|\s|$)",
        r"^机自\d{4}\s*\d{10,14}\s*([\u4e00-\u9fff]{2,4})",
        r"^机自\d{4}\s*([\u4e00-\u9fff]{2,4})(?:\s+\d|\d|\s|—|-|$)",
        r"^机自\d{4}([\u4e00-\u9fff]{2,4})课设",
        r"机自\d{4}([\u4e00-\u9fff]{2,4})",
        r"^(?:工艺课设|课程设计|课设)[-_\s]+([\u4e00-\u9fff]{2,4})",
        r"^([\u4e00-\u9fff]{2,4})(?:-|\s)(?:优秀|良好|中等|及格|合格)",
        r"^([\u4e00-\u9fff]{2,4})(?:-|毕业|毕设|\d|$)",
        r"([\u4e00-\u9fff]{2,4})\d{10}",
    )
    for pattern in patterns:
        match = re.search(pattern, name)
        if match:
            candidate = match.group(1)
            if not any(term in candidate for term in STUDENT_FOLDER_STOP_TERMS):
                return candidate
    if re.fullmatch(r"[\u4e00-\u9fff]{2,4}", name) and not any(
        term in name for term in STUDENT_FOLDER_STOP_TERMS
    ):
        return name
    return None


def student_name_from_folder(folder_name: str) -> str:
    return matched_student_name(folder_name) or folder_name.strip()


def find_student_folders(sample_root: Path):
    selected = []
    directories = sorted(
        (path for path in sample_root.rglob("*") if path.is_dir()),
        key=lambda path: (len(path.parts), str(path).lower()),
    )
    for folder in directories:
        if any(parent in folder.parents for parent in selected):
            continue
        if matched_student_name(folder.name):
            selected.append(folder)
    return selected


def directory_stats(folder: Path):
    files = [path for path in folder.rglob("*") if path.is_file()]
    return len(files), sum(path.stat().st_size for path in files)


def build_evidence(
    plan: Path,
    syllabus_files,
    evaluation_dir: Path,
    material_roots,
    syllabi,
    records,
    support_matrix,
    courses,
):
    course_by_id = {item["id"]: item for item in courses}
    support_codes = defaultdict(set)
    support_indicators = defaultdict(set)
    for link in support_matrix:
        if not link.get("participatesInAttainment", True):
            continue
        support_codes[link["courseId"]].add(link["indicatorCode"].split(".")[0])
        support_indicators[link["courseId"]].add(link["indicatorCode"])

    rows = [
        {
            "id": "ev-plan",
            "planVersionId": "p2022",
            "courseId": None,
            "courseName": "",
            "category": "培养方案",
            "materialType": "培养方案",
            "name": plan.name,
            "path": str(plan.relative_to(ROOT)),
            "type": "DOCX",
            "size": plan.stat().st_size,
            "updatedAt": datetime.fromtimestamp(plan.stat().st_mtime, timezone.utc).isoformat(),
            "requirementCodes": [str(code) for code in range(1, 13)],
            "indicatorCodes": [],
            "cohortYears": [],
            "recordCount": 0,
            "sourceOrigin": "培养方案原件",
            "isUploaded": False,
            "readOnly": True,
        }
    ]

    indexed_paths = {str(plan.relative_to(ROOT))}
    syllabus_by_path = {item["path"]: item for item in syllabi}
    for index, path in enumerate(syllabus_files, start=1):
        source_path = str(path.relative_to(ROOT))
        syllabus = syllabus_by_path.get(source_path)
        course = course_by_id.get(syllabus.get("courseId")) if syllabus else None
        if course is None:
            course = match_course_from_path(path, ROOT, courses)
        course_id = course["id"] if course else None
        course = course_by_id.get(course_id)
        if course and not course_participates(course):
            indexed_paths.add(source_path)
            continue
        cohort_year = infer_cohort_year("", path)
        rows.append(
            {
                "id": f"ev-syllabus-{index:03d}",
                "planVersionId": "p2022",
                "courseId": course_id,
                "courseName": course["name"] if course else (syllabus.get("courseName", "") if syllabus else ""),
                "requirementType": course.get("requirementType", "必修课") if course else "必修课",
                "archiveType": course.get("archiveType", "") if course else "",
                "archiveTemplateId": course.get("archiveTemplateId", "") if course else "",
                "archiveItemCode": "1",
                "category": "课程大纲",
                "materialType": "课程大纲",
                "name": path.name,
                "path": source_path,
                "type": path.suffix.lstrip(".").upper() or "FILE",
                "size": path.stat().st_size,
                "updatedAt": datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat(),
                "requirementCodes": sorted(support_codes.get(course_id, set()), key=int),
                "indicatorCodes": sorted(support_indicators.get(course_id, set())),
                "cohortYears": [cohort_year] if cohort_year else [],
                "recordCount": 0,
                "sourceOrigin": f"{path.relative_to(ROOT).parts[0]}课程大纲",
                "isUploaded": False,
                "readOnly": True,
            }
        )
        indexed_paths.add(source_path)

    records_by_path = defaultdict(list)
    for record in records:
        records_by_path[record["sourcePath"]].append(record)

    archive_index = 0
    folder_index = 0
    for material_root in material_roots:
        source_year = material_root.parent.name
        source_origin = (
            f"{source_year}课程档案（模板样本）"
            if source_year == "2023-2024年"
            else f"{source_year}课程评价资料"
        )
        sample_folders = []
        for sample_root in sorted(
            path for path in material_root.rglob("*") if path.is_dir() and is_student_sample_root(path)
        ):
            sample_folders.extend(find_student_folders(sample_root))
        sample_folders = sorted(set(sample_folders))
        excluded_roots = set(sample_folders)

        for folder in sample_folders:
            course = match_course_from_path(folder, material_root, courses)
            if course and not course_participates(course):
                continue
            course_id = course["id"] if course else None
            file_count, total_size = directory_stats(folder)
            folder_index += 1
            rows.append(
                {
                    "id": f"ev-student-folder-{folder_index:04d}",
                    "planVersionId": "p2022",
                    "courseId": course_id,
                    "courseName": course["name"] if course else "",
                    "requirementType": course.get("requirementType", "必修课") if course else "必修课",
                    "archiveType": course.get("archiveType", "实践环节") if course else "实践环节",
                    "archiveTemplateId": course.get("archiveTemplateId", "practice-course-archive") if course else "practice-course-archive",
                    "archiveItemCode": "10",
                    "category": "学生成果文件夹",
                    "materialType": "学生成果文件夹",
                    "name": student_name_from_folder(folder.name),
                    "studentName": student_name_from_folder(folder.name),
                    "folderName": folder.name,
                    "path": str(folder.relative_to(ROOT)),
                    "type": "FOLDER",
                    "size": total_size,
                    "fileCount": file_count,
                    "updatedAt": datetime.fromtimestamp(folder.stat().st_mtime, timezone.utc).isoformat(),
                    "requirementCodes": sorted(support_codes.get(course_id, set()), key=int),
                    "indicatorCodes": sorted(support_indicators.get(course_id, set())),
                    "cohortYears": [],
                    "recordCount": 0,
                    "sourceOrigin": source_origin,
                    "isDirectory": True,
                    "isUploaded": False,
                    "readOnly": True,
                }
            )

        for path in sorted(item for item in material_root.rglob("*") if item.is_file()):
            if any(root in path.parents for root in excluded_roots):
                continue
            source_path = str(path.relative_to(ROOT))
            if source_path in indexed_paths:
                continue
            archive_index += 1
            course = match_course_from_path(path, material_root, courses)
            if course and not course_participates(course):
                indexed_paths.add(source_path)
                continue
            course_id = course["id"] if course else None
            source_records = records_by_path.get(source_path, [])
            record_indicators = {item["indicatorCode"] for item in source_records}
            indicator_codes = record_indicators or support_indicators.get(course_id, set())
            requirement_codes = (
                {code.split(".")[0] for code in record_indicators}
                if record_indicators
                else support_codes.get(course_id, set())
            )
            rows.append(
                {
                    "id": f"ev-course-{archive_index:05d}",
                    "planVersionId": "p2022",
                    "courseId": course_id,
                    "courseName": course["name"] if course else "",
                    "requirementType": course.get("requirementType", "必修课") if course else "必修课",
                    "archiveType": course.get("archiveType", "") if course else "",
                    "archiveTemplateId": course.get("archiveTemplateId", "") if course else "",
                    "archiveItemCode": archive_item_code(path),
                    "category": "课程评价资料",
                    "materialType": archive_material_type(path, course),
                    "name": path.name,
                    "path": source_path,
                    "type": path.suffix.lstrip(".").upper() or "FILE",
                    "size": path.stat().st_size,
                    "updatedAt": datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat(),
                    "requirementCodes": sorted(requirement_codes, key=int),
                    "indicatorCodes": sorted(indicator_codes),
                    "cohortYears": sorted(
                        {item["cohortYear"] for item in source_records if item.get("cohortYear")}
                        | (
                            {infer_cohort_year("", path)}
                            if source_year != "2023-2024年" and infer_cohort_year("", path)
                            else set()
                        )
                    ),
                    "recordCount": len(source_records),
                    "sourceOrigin": source_origin,
                    "isUploaded": False,
                    "readOnly": True,
                }
            )
            indexed_paths.add(source_path)
    return rows


def build_course_teacher_assignments(syllabi, courses, teachers):
    course_by_id = {item["id"]: item for item in courses}
    teacher_by_name = {item["name"]: item for item in teachers}
    eligible_courses = [
        item
        for item in courses
        if item.get("inSupportMatrix")
        and course_participates(item)
    ]
    eligible_ids = {item["id"] for item in eligible_courses}
    assignments = {}

    def add_assignment(teacher_id, course_id, source_type, status, source_path=""):
        # Each course keeps one responsible teacher. The professional owner
        # can replace or clear this initial recognition in the application.
        if course_id in assignments:
            return
        assignments[course_id] = {
            "teacherId": teacher_id,
            "courseId": course_id,
            "planVersionId": "p2022",
            "assignmentRole": "课程维护教师",
            "sourceType": source_type,
            "sourcePath": source_path,
            "status": status,
            "active": True,
            "permissions": ["course.evaluate", "evidence.upload", "archive.maintain"],
        }

    owner_markers = ("课程负责人", "课程责任人", "执笔人")
    for syllabus in syllabi:
        course_id = syllabus.get("courseId")
        if course_id not in eligible_ids:
            continue
        relative_path = syllabus.get("path", "")
        path = ROOT / relative_path
        blocks = []
        if path.suffix.lower() == ".docx" and path.exists():
            try:
                document = Document(path)
                blocks.extend(plain(item.text) for item in document.paragraphs if plain(item.text))
                for table in document.tables:
                    for row in table.rows:
                        text = " | ".join(plain(cell.text) for cell in row.cells)
                        if text:
                            blocks.append(text)
            except Exception:
                pass
        for teacher_name, teacher in teacher_by_name.items():
            identified = teacher_name in path.name or any(
                teacher_name in text and any(marker in text for marker in owner_markers)
                for text in blocks
            )
            if identified:
                add_assignment(
                    teacher["id"],
                    course_id,
                    "课程大纲负责人识别",
                    "资料识别",
                    relative_path,
                )

    rows = []
    for index, item in enumerate(
        sorted(
            assignments.values(),
            key=lambda row: (
                next(t["employeeNo"] for t in teachers if t["id"] == row["teacherId"]),
                course_by_id[row["courseId"]].get("sequence", 9999),
            ),
        ),
        start=1,
    ):
        rows.append({"id": f"tca-{index:03d}", **item})
    return rows


def build_access_control(teachers):
    permission_catalog = [
        {"id": "dashboard.view", "name": "查看达成评价驾驶舱", "domain": "总览"},
        {"id": "task.view", "name": "查看本人待办任务", "domain": "任务"},
        {"id": "major.view", "name": "查看专业认证台账", "domain": "专业"},
        {"id": "plan.view", "name": "查看培养方案", "domain": "培养方案"},
        {"id": "plan.manage", "name": "修订培养方案版本", "domain": "培养方案"},
        {"id": "plan.approve", "name": "审核发布培养方案", "domain": "培养方案"},
        {"id": "requirement.view", "name": "查看毕业要求与指标点", "domain": "毕业要求"},
        {"id": "requirement.manage", "name": "维护毕业要求与指标点", "domain": "毕业要求"},
        {"id": "curriculum.view", "name": "查看课程体系", "domain": "课程"},
        {"id": "matrix.view", "name": "查看课程支撑矩阵", "domain": "矩阵"},
        {"id": "matrix.manage", "name": "维护课程支撑矩阵", "domain": "矩阵"},
        {"id": "evaluation.view", "name": "查看指标点评价课程与权重", "domain": "达成评价"},
        {"id": "evaluation.configure", "name": "配置指标点评价课程与权重", "domain": "达成评价"},
        {"id": "course.configure", "name": "配置课程负责教师与课程档案", "domain": "课程"},
        {"id": "course.evaluate", "name": "录入并提交课程目标评价", "domain": "课程评价"},
        {"id": "course.review", "name": "审核课程目标评价", "domain": "课程评价"},
        {"id": "evidence.upload", "name": "上传课程证据材料", "domain": "证据"},
        {"id": "evidence.review", "name": "检查证据材料完整性", "domain": "证据"},
        {"id": "attainment.calculate", "name": "计算毕业要求达成度", "domain": "达成评价"},
        {"id": "attainment.review", "name": "审核毕业要求达成结果", "domain": "达成评价"},
        {"id": "improvement.manage", "name": "建立并跟踪改进任务", "domain": "持续改进"},
        {"id": "improvement.supervise", "name": "督办持续改进闭环", "domain": "持续改进"},
        {"id": "report.export", "name": "导出业务报告", "domain": "报告"},
        {"id": "report.approve", "name": "审核归档报告", "domain": "报告"},
        {"id": "source.view", "name": "查看原始资料与导入校验", "domain": "资料"},
        {"id": "user.manage", "name": "管理用户与角色授权", "domain": "系统"},
        {"id": "system.manage", "name": "维护组织、字典与系统配置", "domain": "系统"},
        {"id": "audit.view", "name": "查看操作审计日志", "domain": "系统"},
    ]
    common_view = [
        "dashboard.view",
        "task.view",
        "plan.view",
        "requirement.view",
        "curriculum.view",
        "matrix.view",
        "evaluation.view",
    ]
    roles = [
        {
            "id": "role-teacher",
            "name": "课程教师",
            "shortName": "教师",
            "scope": "本人负责的课程、评价结果和课程档案",
            "summary": "负责本人课程的大纲、考核评价、档案材料和持续改进维护。",
            "permissions": common_view + ["course.evaluate", "course.review", "evidence.upload"],
            "tasks": [
                "维护本人负责课程的大纲、课程目标和考核项映射",
                "录入或导入成绩并完成课程目标达成评价",
                "上传试卷、评分标准、学生样本和审核材料",
                "检查课程档案完整性并填写持续改进记录",
            ],
        },
        {
            "id": "role-major-owner",
            "name": "专业负责人",
            "shortName": "专业负责人",
            "scope": "本专业全部方案版本、届别与课程",
            "summary": "负责培养方案、支撑矩阵、毕业要求评价和专业持续改进。",
            "permissions": common_view
            + [
                "major.view",
                "plan.manage",
                "requirement.manage",
                "matrix.manage",
                "evaluation.configure",
                "course.configure",
                "course.review",
                "evidence.upload",
                "evidence.review",
                "attainment.calculate",
                "attainment.review",
                "improvement.manage",
                "report.export",
                "source.view",
            ],
            "tasks": [
                "维护培养方案版本和12项毕业要求",
                "分配课程负责教师并设置需要建立档案的课程",
                "审核课程目标与指标点支撑关系",
                "从支撑课程中配置指标点评价课程及权重",
                "汇总指标点及毕业要求达成度",
                "建立专业持续改进任务并跟踪验证",
            ],
        },
        {
            "id": "role-vice-dean",
            "name": "教学副院长",
            "shortName": "教学副院长",
            "scope": "本单位全部认证专业",
            "summary": "承担业务审核、质量监控、风险督办和结果归档责任。",
            "permissions": common_view
            + [
                "major.view",
                "plan.approve",
                "course.review",
                "evidence.review",
                "attainment.review",
                "improvement.supervise",
                "report.export",
                "report.approve",
                "source.view",
            ],
            "tasks": [
                "审核培养方案发布与版本冻结",
                "审定毕业要求达成评价结果",
                "督办低达成指标点整改",
                "审核归档认证报告和评价快照",
            ],
        },
        {
            "id": "role-system-admin",
            "name": "系统管理员",
            "shortName": "系统管理员",
            "scope": "系统组织、账号、角色、字典和接口",
            "summary": "维护平台运行与授权，不代替业务负责人审批达成结论。",
            "permissions": common_view
            + [
                "major.view",
                "source.view",
                "evidence.review",
                "user.manage",
                "course.configure",
                "system.manage",
                "audit.view",
            ],
            "tasks": [
                "维护用户账号、角色和数据范围",
                "同步专业、课程与人员基础字典",
                "配置统一身份认证和系统接口",
                "执行备份恢复并检查操作审计日志",
            ],
        },
    ]
    users = [
        {"id": "u-major-owner", "account": "major.owner", "name": "专业负责人示例", "roleId": "role-major-owner", "scope": "机械设计制造及其自动化", "status": "启用"},
        {"id": "u-vice-dean", "account": "vice.dean", "name": "教学副院长示例", "roleId": "role-vice-dean", "scope": "全部认证专业", "status": "启用"},
        {"id": "u-system-admin", "account": "system.admin", "name": "系统管理员", "roleId": "role-system-admin", "scope": "全系统", "status": "启用"},
    ]
    users.extend(
        {
            "id": f"u-{teacher['employeeNo']}",
            "account": teacher["employeeNo"],
            "employeeNo": teacher["employeeNo"],
            "teacherId": teacher["id"],
            "name": teacher["name"],
            "roleId": "role-teacher",
            "scope": "本人负责的课程与课程档案",
            "status": "启用",
            "source": "毕业设计指导老师名单",
        }
        for teacher in teachers
    )
    user_tasks = [
        {"id": "task-01", "roleId": "role-teacher", "title": "完成本人课程目标评价", "object": "本人负责课程 / 当前评价年级", "dueDate": "2026-07-20", "priority": "高", "status": "待处理", "action": "录入成绩与证据"},
        {"id": "task-02", "roleId": "role-teacher", "title": "检查课程档案完整性", "object": "大纲、考核、样本、评价与改进材料", "dueDate": "2026-07-22", "priority": "中", "status": "进行中", "action": "维护课程档案"},
        {"id": "task-03", "roleId": "role-teacher", "title": "复核课程目标与考核项映射", "object": "本人负责课程的2022版大纲", "dueDate": "2026-07-24", "priority": "高", "status": "待审核", "action": "复核评价规则"},
        {"id": "task-04", "roleId": "role-teacher", "title": "填写课程持续改进记录", "object": "低达成课程目标与改进措施", "dueDate": "2026-07-28", "priority": "中", "status": "进行中", "action": "补充改进记录"},
        {"id": "task-05", "roleId": "role-major-owner", "title": "确认12项毕业要求评价口径", "object": "机自2022版培养方案", "dueDate": "2026-07-19", "priority": "高", "status": "待处理", "action": "确认口径"},
        {"id": "task-06", "roleId": "role-major-owner", "title": "配置课程负责教师与档案范围", "object": "机自2022版评价支撑课程", "dueDate": "2026-07-26", "priority": "中", "status": "进行中", "action": "进入课程配置"},
        {"id": "task-07", "roleId": "role-vice-dean", "title": "审核机自评价规则", "object": "2022版培养方案", "dueDate": "2026-07-28", "priority": "高", "status": "待审核", "action": "业务审批"},
        {"id": "task-08", "roleId": "role-vice-dean", "title": "检查专业认证建设进度", "object": "3个专业", "dueDate": "2026-07-31", "priority": "中", "status": "待处理", "action": "质量督办"},
        {"id": "task-09", "roleId": "role-system-admin", "title": "核对四类角色授权", "object": "用户与角色管理", "dueDate": "2026-07-18", "priority": "高", "status": "进行中", "action": "维护授权"},
        {"id": "task-10", "roleId": "role-system-admin", "title": "执行数据备份与接口检查", "object": "系统运行环境", "dueDate": "2026-07-21", "priority": "中", "status": "待处理", "action": "系统维护"},
    ]
    return permission_catalog, roles, users, user_tasks


def summarize_import(data):
    mapped_syllabi = sum(
        1
        for syllabus in data["syllabi"]
        if next(course for course in data["courses"] if course["id"] == syllabus["courseId"])["inSupportMatrix"]
    )
    cohort_counts = Counter(record.get("cohortYear") for record in data["attainmentRecords"])
    evaluation_requirements = [
        item for item in data["requirements"] if item.get("participatesInAttainment", True)
    ]
    evaluation_indicators = [
        item for item in data["indicators"] if item.get("participatesInAttainment", True)
    ]
    evaluation_links = [
        item for item in data["supportMatrix"] if item.get("participatesInAttainment", True)
    ]
    evidence_type_counts = Counter(item.get("materialType", item.get("category")) for item in data["evidence"])
    applicable_years = {
        item["gradeYear"]
        for item in data["cohorts"]
        if item["planVersionId"] == "p2022"
    }
    in_scope_records = [
        item for item in data["attainmentRecords"] if item.get("cohortYear") in applicable_years
    ]
    syllabus_evidence = [item for item in data["evidence"] if item.get("materialType") == "课程大纲"]
    required_catalog = [item for item in data["courseCatalog"] if item.get("requirementType") == "必修课"]
    elective_catalog = [item for item in data["courseCatalog"] if item.get("requirementType") == "选修课"]
    plan_2022 = next(item for item in data["planVersions"] if item["id"] == "p2022")
    credit_summary = plan_2022.get("creditSummary", {})

    def total_number(items, field, unit=None):
        values = []
        for item in items:
            if unit and item.get("durationUnit") != unit:
                continue
            match = re.search(r"\d+(?:\.\d+)?", str(item.get(field, "")))
            if match:
                values.append(float(match.group()))
        return round(sum(values), 2)

    return {
        "requirements": len(data["requirements"]),
        "indicators": len(data["indicators"]),
        "matrixCourses": sum(course["inSupportMatrix"] for course in data["courses"]),
        "matrixLinks": len(data["supportMatrix"]),
        "evaluationRequirements": len(evaluation_requirements),
        "evaluationIndicators": len(evaluation_indicators),
        "attainmentSupportLinks": len(evaluation_links),
        "excludedRequirementCodes": [
            item["code"]
            for item in data["requirements"]
            if not item.get("participatesInAttainment", True)
        ],
        "syllabi": len(data["syllabi"]),
        "mappedSyllabi": mapped_syllabi,
        "objectives": len(data["objectives"]),
        "objectiveMappings": len(data["objectiveMappings"]),
        "assessmentItems": len(data["assessmentItems"]),
        "attainmentRecords": len(data["attainmentRecords"]),
        "attainmentRecordsInPlanCohorts": len(in_scope_records),
        "attainmentRecordsExcludedByCohort": len(data["attainmentRecords"]) - len(in_scope_records),
        "attainmentByCohort": {str(key): value for key, value in cohort_counts.items()},
        "syllabusFiles": len(syllabus_evidence),
        "syllabusFileCourses": len({item["courseId"] for item in syllabus_evidence if item.get("courseId")}),
        "syllabusFilesUnmatched": sum(1 for item in syllabus_evidence if not item.get("courseId")),
        "evidenceFiles": len(data["evidence"]),
        "evidenceCourses": len({item["courseId"] for item in data["evidence"] if item.get("courseId")}),
        "evidenceUnmatched": sum(1 for item in data["evidence"] if item.get("category") == "课程评价资料" and not item.get("courseId")),
        "studentFolders": sum(1 for item in data["evidence"] if item.get("isDirectory")),
        "theoryCourses": sum(1 for item in data["courses"] if item.get("archiveType") == "理论课程"),
        "practiceCourses": sum(1 for item in data["courses"] if item.get("archiveType") == "实践环节"),
        "catalogCourses": len(data["courseCatalog"]),
        "requiredCourses": len(required_catalog),
        "electiveCourses": len(elective_catalog),
        "requiredCredits": credit_summary.get("requiredCredits", total_number(required_catalog, "credits")),
        "electiveCredits": credit_summary.get("minimumElectiveCredits", total_number(elective_catalog, "credits")),
        "graduationCredits": credit_summary.get("totalCredits", plan_2022.get("credits")),
        "catalogListedCredits": total_number(data["courseCatalog"], "credits"),
        "requiredHours": total_number(required_catalog, "hours", "学时"),
        "electiveHours": total_number(elective_catalog, "hours", "学时"),
        "requiredWeeks": total_number(required_catalog, "hours", "周"),
        "electiveWeeks": total_number(elective_catalog, "hours", "周"),
        "electiveMatrixCourses": sum(
            1 for item in data["courses"] if item.get("inSupportMatrix") and item.get("requirementType") == "选修课"
        ),
        "electiveMatrixLinksExcluded": sum(
            1
            for item in data["supportMatrix"]
            if item.get("exclusionReason") == "普通任选课不参与毕业要求支撑"
        ),
        "teachers": len(data.get("teachers", [])),
        "teacherAccounts": sum(
            1 for item in data.get("users", []) if item.get("teacherId")
        ),
        "courseAssignments": len(data.get("courseAssignments", [])),
        "identifiedCourseAssignments": sum(
            1 for item in data.get("courseAssignments", []) if item.get("status") == "资料识别"
        ),
        "pendingCourseAssignments": sum(
            1 for item in data.get("courseAssignments", []) if item.get("status") == "待确认"
        ),
        "assignedTeachers": len(
            {item["teacherId"] for item in data.get("courseAssignments", []) if item.get("active")}
        ),
        "assignedCourses": len(
            {item["courseId"] for item in data.get("courseAssignments", []) if item.get("active")}
        ),
        "archiveEligibleCourses": sum(
            1 for item in data.get("courses", []) if item.get("archiveEligible")
        ),
        "archiveRequiredCourses": sum(
            1 for item in data.get("courses", []) if item.get("archiveRequired")
        ),
        "evaluationMatrixLinks": len(data.get("evaluationMatrix", [])),
        "selectedEvaluationLinks": sum(
            1 for item in data.get("evaluationMatrix", []) if item.get("selected")
        ),
        "configuredEvaluationIndicators": len(
            {
                item.get("indicatorId")
                for item in data.get("evaluationMatrix", [])
                if item.get("selected")
            }
        ),
        "evidenceByType": dict(evidence_type_counts),
    }


def build_data():
    plan, plan_source, syllabus_dir, evaluation_dir = find_source_paths()
    teachers = parse_teacher_list()
    material_roots = find_course_material_roots(evaluation_dir)
    syllabus_files = find_all_syllabus_files()
    plan_doc = Document(plan)
    requirements, indicators = parse_requirements(plan_doc)
    catalog = parse_catalog(plan_doc)
    apply_credit_workbook_course_overrides(catalog)
    credit_summary = parse_credit_summary(plan_doc)
    courses, support_matrix = parse_matrix(plan_doc, indicators, catalog)
    add_evaluation_courses(evaluation_dir, courses, catalog)
    add_syllabus_courses(syllabus_files, courses, catalog)
    assign_archive_types(courses, material_roots)
    syllabi, objectives, objective_mappings, assessment_items = parse_syllabi(
        syllabus_files, courses, indicators
    )
    course_assignments = build_course_teacher_assignments(syllabi, courses, teachers)
    assign_archive_types(courses, material_roots)
    attainment_records, diagnostics = parse_attainment_records(evaluation_dir, courses)
    evaluation_matrix = build_evaluation_matrix(
        support_matrix,
        attainment_records,
        courses,
        grade_start=2022,
        grade_end=2025,
    )
    permission_catalog, roles, users, user_tasks = build_access_control(teachers)
    now = datetime.now(timezone.utc).isoformat()
    data = {
        "schemaVersion": 14,
        "meta": {
            "schoolId": "slut",
            "schoolName": "陕西理工大学",
            "collegeId": "college-me",
            "systemName": "专业认证达成评价与持续改进平台",
            "sourceRevision": now,
            "updatedAt": now,
            "focusMajorId": "m-me",
            "focusPlanVersionId": "p2022",
            "focusCohortYear": 2022,
            "planSource": str(plan_source.relative_to(ROOT)),
            "creditCalculationSource": str(CREDIT_WORKBOOK_PATH.relative_to(ROOT)),
            "creditCalculationSheet": CREDIT_WORKSHEET_NAME,
            "syllabusSource": "工作目录内全部课程大纲（DOCX/PDF）",
            "evaluationSource": str(evaluation_dir.relative_to(ROOT)),
            "archiveTemplateSource": "2023-2024年课程档案：理论课参照机械原理，实践环节参照毕业设计",
            "teacherSource": str(TEACHER_LIST_PATH),
            "levelWeights": LEVEL_WEIGHTS,
            "attainmentRequirementCodes": [str(code) for code in range(1, 13)],
            "excludedRequirementCodes": ["0"],
            "calculationNote": "培养方案课程支撑矩阵保持原始H/M/L关系；凡原始矩阵中支撑毕业要求1-12的课程，无论必修、限选、二选一或其他选修性质，均保留为指标点评价候选课程，由专业负责人配置参与评价的课程及权重。校本0思想品德不进入计算。二选一课程按选择组使用实际修读课程的评价数据。2022版只评价2022-2025级，2026版只评价2026-2029级，每个年级独立计算与改进；缺失课程评价不以0分代替，单独计入数据覆盖率。",
            "curriculumPolicy": "培养方案原始支撑矩阵中的全部课程均进入认证评价范围，不因课程性质被排除；专业负责人可为这些课程配置评价权重，并自主设置是否建立完整课程档案。",
            "evaluationPolicy": "培养方案H/M/L支撑关系保持不变；专业负责人只能从各指标点已有支撑课程中选择实际评价课程，并设置合计100%的评价权重。评价方案绑定培养方案版本，各年级分别使用本年级课程评价数据。",
            "teacherAccessPolicy": "课程教师按专业负责人配置的教师—课程关系查看本人课程；不要求每位教师固定负责课程数量。",
        },
        "permissionCatalog": permission_catalog,
        "roles": roles,
        "users": users,
        "teachers": teachers,
        "courseAssignments": course_assignments,
        "userTasks": user_tasks,
        "majors": [
            {
                "id": "m-me",
                "code": "080202",
                "name": "机械设计制造及其自动化",
                "shortName": "机自",
                "accreditationType": "工程教育认证",
                "status": "重点建设",
                "activePlanVersionId": "p2022",
                "dataStatus": "真实资料已接入",
            },
            {
                "id": "m-mct",
                "code": "080301",
                "name": "测控技术与仪器",
                "shortName": "测控",
                "accreditationType": "工程教育认证",
                "status": "待建设",
                "activePlanVersionId": "p-mct-2022",
                "dataStatus": "框架已预留",
            },
            {
                "id": "m-ve",
                "code": "080207",
                "name": "车辆工程",
                "shortName": "车辆",
                "accreditationType": "工程教育认证",
                "status": "待建设",
                "activePlanVersionId": "p-ve-2022",
                "dataStatus": "框架已预留",
            },
        ],
        "planVersions": [
            {
                "id": "p2022",
                "majorId": "m-me",
                "name": "2022版培养方案",
                "versionNo": "2022R1",
                "gradeStart": 2022,
                "gradeEnd": 2025,
                "credits": credit_summary["totalCredits"],
                "creditSummary": credit_summary,
                "status": "执行中",
                "lifecycle": "已发布",
                "publishedAt": "2022-09-01",
                "sourcePath": str(plan_source.relative_to(ROOT)),
                "creditSourcePath": str(CREDIT_WORKBOOK_PATH.relative_to(ROOT)),
                "revisionReason": "毕业要求、指标点和支撑矩阵取自培养方案原件；毕业学分按2025修订计算表的课程体系学分结构表执行。",
            },
            {
                "id": "p-mct-2022",
                "majorId": "m-mct",
                "name": "培养方案待导入",
                "versionNo": "PENDING",
                "gradeStart": 2022,
                "gradeEnd": 2025,
                "credits": None,
                "status": "待导入",
                "lifecycle": "资料准备",
                "publishedAt": "",
                "sourcePath": "",
                "revisionReason": "保留专业与版本接口，待接入正式培养方案。",
            },
            {
                "id": "p-me-2026-draft",
                "majorId": "m-me",
                "name": "2026版培养方案（草稿）",
                "versionNo": "2026-DRAFT",
                "gradeStart": 2026,
                "gradeEnd": 2029,
                "credits": None,
                "status": "草稿",
                "lifecycle": "修订准备",
                "publishedAt": "",
                "sourcePath": "",
                "parentPlanVersionId": "p2022",
                "revisionReason": "预留下一轮培养方案修订版本，可由2022版复制后修订并上传新方案及课程资料。",
            },
            {
                "id": "p-ve-2022",
                "majorId": "m-ve",
                "name": "培养方案待导入",
                "versionNo": "PENDING",
                "gradeStart": 2022,
                "gradeEnd": 2025,
                "credits": None,
                "status": "待导入",
                "lifecycle": "资料准备",
                "publishedAt": "",
                "sourcePath": "",
                "revisionReason": "保留专业与版本接口，待接入正式培养方案。",
            },
        ],
        "cohorts": [
            {
                "id": f"cohort-me-{year}",
                "majorId": "m-me",
                "planVersionId": "p2022",
                "gradeYear": year,
                "name": f"机自{str(year)[-2:]}级",
                "status": "在读" if year >= 2022 else "已毕业",
            }
            for year in range(2022, 2026)
        ]
        + [
            {
                "id": f"cohort-me-{year}",
                "majorId": "m-me",
                "planVersionId": "p-me-2026-draft",
                "gradeYear": year,
                "name": f"机自{str(year)[-2:]}级",
                "status": "待执行",
            }
            for year in range(2026, 2030)
        ],
        "requirements": requirements,
        "indicators": indicators,
        "courseCatalog": catalog,
        "courses": courses,
        "syllabi": syllabi,
        "objectives": objectives,
        "objectiveMappings": objective_mappings,
        "assessmentItems": assessment_items,
        "materialTemplates": build_material_templates(material_roots),
        "supportMatrix": support_matrix,
        "evaluationMatrix": evaluation_matrix,
        "attainmentRecords": attainment_records,
        "manualAttainments": [],
        "improvements": [],
        "evidence": build_evidence(
            plan_source,
            syllabus_files,
            evaluation_dir,
            material_roots,
            syllabi,
            attainment_records,
            support_matrix,
            courses,
        ),
        "reportSnapshots": [
            {
                "id": "rs-2022-stage",
                "planVersionId": "p2022",
                "cohortYear": 2022,
                "name": "机自2022级毕业要求达成阶段测算",
                "type": "CSV",
                "status": "可导出",
                "generatedAt": "",
            }
        ],
        "schoolInterfaces": [
            {
                "id": "api-identity",
                "name": "统一身份认证接口",
                "direction": "接入",
                "status": "预留",
                "desc": "后期对接学校统一身份认证与角色权限。",
            },
            {
                "id": "api-academic",
                "name": "教务数据同步接口",
                "direction": "接入",
                "status": "预留",
                "desc": "后期同步专业、课程、学生、成绩与开课任务。",
            },
            {
                "id": "api-quality",
                "name": "校级质量平台上报接口",
                "direction": "上报",
                "status": "预留",
                "desc": "上报达成评价结果、覆盖率、证据目录和报告快照。",
            },
        ],
        "importDiagnostics": diagnostics,
    }
    data["importSummary"] = summarize_import(data)
    return data


if __name__ == "__main__":
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    output = DATA_DIR / "source-data.json"
    payload = build_data()
    output.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(payload["importSummary"], ensure_ascii=False, indent=2))
    print(f"Wrote {output}")
