const http = require("http");
const fs = require("fs");
const path = require("path");
const url = require("url");
const { spawn } = require("child_process");

const PORT = Number(process.env.PORT || 5177);
const APP_ROOT = __dirname;
const WORKSPACE_ROOT = path.resolve(APP_ROOT, "..");
const PUBLIC_DIR = path.join(APP_ROOT, "public");
const DATA_DIR = path.join(APP_ROOT, "data");
const UPLOAD_DIR = path.join(APP_ROOT, "uploads");
const SOURCE_FILE = path.join(DATA_DIR, "source-data.json");
const DB_FILE = path.join(DATA_DIR, "db.json");
const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pdf": "application/pdf",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".xlsm": "application/vnd.ms-excel.sheet.macroEnabled.12",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".doc": "application/msword",
  ".zip": "application/zip",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

function loadSourceSeed() {
  if (!fs.existsSync(SOURCE_FILE)) {
    throw new Error("缺少 data/source-data.json，请先运行培养方案导入脚本。 ");
  }
  return JSON.parse(fs.readFileSync(SOURCE_FILE, "utf8"));
}

const sourceSeed = loadSourceSeed();

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function ensureDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) {
    writeDb(clone(sourceSeed));
    return;
  }
  try {
    const current = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    const staleSchema = current.schemaVersion !== sourceSeed.schemaVersion;
    const staleSource = current.meta?.sourceRevision !== sourceSeed.meta?.sourceRevision;
    if (!staleSchema && !staleSource) return;
    fs.copyFileSync(DB_FILE, path.join(DATA_DIR, `db.backup.${Date.now()}.json`));
    const next = clone(sourceSeed);
    const preserveManagedConfiguration = Number(current.schemaVersion || 0) >= 13;
    if (preserveManagedConfiguration) {
      const validTeacherIds = new Set((next.teachers || []).map((item) => item.id));
      const validCourseIds = new Set((next.courses || []).map((item) => item.id));
      next.courseAssignments = (current.courseAssignments || []).filter(
        (item) => validTeacherIds.has(item.teacherId) && validCourseIds.has(item.courseId),
      );
      const currentCourseById = new Map((current.courses || []).map((item) => [item.id, item]));
      for (const course of next.courses || []) {
        const previous = currentCourseById.get(course.id);
        if (!previous || !course.archiveEligible) continue;
        course.archiveRequired = previous.archiveRequired === true;
        course.archiveConfiguredByUserId = previous.archiveConfiguredByUserId || "";
        course.archiveConfiguredAt = previous.archiveConfiguredAt || "";
      }
      const currentEvaluationByKey = new Map(
        (current.evaluationMatrix || []).map((item) => [
          `${item.planVersionId}:${item.indicatorId}:${item.courseId}`,
          item,
        ]),
      );
      for (const item of next.evaluationMatrix || []) {
        const previous = currentEvaluationByKey.get(
          `${item.planVersionId}:${item.indicatorId}:${item.courseId}`,
        );
        if (!previous?.configuredByUserId) continue;
        item.selected = previous.selected === true;
        item.weight = previous.selected === true ? round(previous.weight) : 0;
        item.source = previous.source || item.source;
        item.configuredByUserId = previous.configuredByUserId || "";
        item.configuredAt = previous.configuredAt || "";
      }
    }
    const eligibleEvidenceCourseIds = new Set(
      (next.courses || [])
        .filter((item) => item.participatesInAttainment !== false)
        .map((item) => item.id),
    );
    const uploadedEvidence = (current.evidence || []).filter(
      (item) => item.isUploaded && eligibleEvidenceCourseIds.has(item.courseId),
    );
    next.evidence = [...(next.evidence || []), ...uploadedEvidence];
    next.manualAttainments = current.manualAttainments || next.manualAttainments || [];
    next.improvements = current.improvements || next.improvements || [];
    writeDb(next);
  } catch {
    writeDb(clone(sourceSeed));
  }
}

function readDb() {
  ensureDb();
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
}

function writeDb(db) {
  db.meta.updatedAt = new Date().toISOString();
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), "utf8");
}

function round(value) {
  return Number(Number(value || 0).toFixed(4));
}

function buildPlanView(db, planVersionId) {
  const plan = db.planVersions.find((item) => item.id === planVersionId) || db.planVersions[0];
  const allRequirements = db.requirements
    .filter((item) => item.planVersionId === plan.id)
    .sort((a, b) => Number(a.code) - Number(b.code));
  const requirements = allRequirements.filter(
    (item) => item.participatesInAttainment !== false && String(item.code) !== "0",
  );
  const schoolRequirements = allRequirements.filter(
    (item) => item.participatesInAttainment === false || String(item.code) === "0",
  );
  const requirementIds = new Set(requirements.map((item) => item.id));
  const schoolRequirementIds = new Set(schoolRequirements.map((item) => item.id));
  const allIndicators = db.indicators
    .filter((item) => requirementIds.has(item.requirementId) || schoolRequirementIds.has(item.requirementId))
    .sort((a, b) => a.code.localeCompare(b.code, "zh-CN", { numeric: true }));
  const indicators = allIndicators
    .filter((item) => requirementIds.has(item.requirementId))
    .filter((item) => item.participatesInAttainment !== false && String(item.code) !== "0");
  const schoolIndicators = allIndicators.filter(
    (item) => schoolRequirementIds.has(item.requirementId) || item.participatesInAttainment === false,
  );
  const indicatorIds = new Set(indicators.map((item) => item.id));
  const schoolIndicatorIds = new Set(schoolIndicators.map((item) => item.id));
  const allMatrixCourses = db.courses.filter(
    (item) => item.planVersionId === plan.id && item.inSupportMatrix,
  );
  // Kept for API compatibility; no matrix course is excluded by course nature.
  const electiveMatrixCourses = [];
  const courses = allMatrixCourses
    .sort((a, b) => Number(a.sequence) - Number(b.sequence));
  const courseIds = new Set(courses.map((item) => item.id));
  const allMatrixCourseIds = new Set(allMatrixCourses.map((item) => item.id));
  const sourceLinks = db.supportMatrix.filter(
    (item) => item.planVersionId === plan.id && allMatrixCourseIds.has(item.courseId),
  );
  const allLinks = sourceLinks.filter(
    (item) => courseIds.has(item.courseId),
  );
  const links = allLinks.filter(
    (item) => indicatorIds.has(item.indicatorId) && item.participatesInAttainment !== false,
  );
  const excludedLinks = allLinks.filter((item) => schoolIndicatorIds.has(item.indicatorId));
  const excludedElectiveLinks = [];
  const linkByCourse = new Map();
  for (const link of links) {
    if (!linkByCourse.has(link.courseId)) linkByCourse.set(link.courseId, []);
    linkByCourse.get(link.courseId).push(link);
  }
  const levelCounts = links.reduce(
    (counts, item) => ({ ...counts, [item.level]: (counts[item.level] || 0) + 1 }),
    { H: 0, M: 0, L: 0 },
  );
  const supportedIndicators = new Set(links.map((item) => item.indicatorId));
  const evaluationByLink = new Map(
    (db.evaluationMatrix || [])
      .filter((item) => item.planVersionId === plan.id)
      .map((item) => [`${item.courseId}:${item.indicatorId}`, item]),
  );
  const evaluationLinks = links.map((link) => {
    const configured = evaluationByLink.get(`${link.courseId}:${link.indicatorId}`);
    return {
      ...link,
      evaluationSelected: configured?.selected === true,
      evaluationWeight: configured?.selected === true ? round(configured.weight) : 0,
      evaluationSource: configured?.source || "未配置",
      evaluationConfiguredByUserId: configured?.configuredByUserId || "",
      evaluationConfiguredAt: configured?.configuredAt || "",
    };
  });
  const selectedEvaluationLinks = evaluationLinks.filter((item) => item.evaluationSelected);
  const configuredEvaluationIndicators = new Set(
    selectedEvaluationLinks.map((item) => item.indicatorId),
  );
  const syllabusCourseIds = new Set(db.syllabi.map((item) => item.courseId));
  const matrixRows = courses.map((course) => ({
    ...course,
    links: (linkByCourse.get(course.id) || []).sort((a, b) =>
      a.indicatorCode.localeCompare(b.indicatorCode, "zh-CN", { numeric: true }),
    ),
    syllabusCount: db.syllabi.filter((item) => item.courseId === course.id).length,
  }));
  return {
    plan,
    requirements,
    indicators,
    schoolRequirements,
    schoolIndicators,
    excludedLinks,
    excludedElectiveLinks,
    electiveMatrixCourses,
    courses,
    links,
    evaluationLinks,
    selectedEvaluationLinks,
    matrixRows,
    stats: {
      requirementCount: requirements.length,
      indicatorCount: indicators.length,
      matrixCourseCount: courses.length,
      matrixLinkCount: links.length,
      supportedIndicatorCount: supportedIndicators.size,
      evaluationCandidateCount: evaluationLinks.length,
      selectedEvaluationLinkCount: selectedEvaluationLinks.length,
      configuredEvaluationIndicatorCount: configuredEvaluationIndicators.size,
      syllabusAttachedCourseCount: courses.filter((item) => syllabusCourseIds.has(item.id)).length,
      levelCounts,
      sourceRequirementCount: allRequirements.length,
      sourceIndicatorCount: allIndicators.length,
      sourceMatrixCourseCount: allMatrixCourses.length,
      sourceMatrixLinkCount: sourceLinks.length,
      excludedRequirementCount: schoolRequirements.length,
      excludedIndicatorCount: schoolIndicators.length,
      excludedMatrixLinkCount: excludedLinks.length + excludedElectiveLinks.length,
      excludedElectiveCourseCount: electiveMatrixCourses.length,
      excludedElectiveMatrixLinkCount: excludedElectiveLinks.length,
    },
  };
}

function send(res, status, data, type = "application/json; charset=utf-8", headers = {}) {
  const body = type.startsWith("application/json") ? JSON.stringify(data) : data;
  res.writeHead(status, {
    "Content-Type": type,
    "Access-Control-Allow-Origin": "*",
    ...headers,
  });
  res.end(body);
}

function exportMatrixCsv(db, planVersionId) {
  const view = buildPlanView(db, planVersionId);
  const indicators = view.indicators;
  const linkMap = new Map(view.links.map((item) => [`${item.courseId}:${item.indicatorId}`, item.level]));
  const rows = [
    ["序号", "课程代码", "课程名称", ...indicators.map((item) => item.code), "支撑指标点数"],
    ...view.courses.map((course) => [
      course.sequence,
      course.code,
      course.name,
      ...indicators.map((indicator) => linkMap.get(`${course.id}:${indicator.id}`) || ""),
      view.links.filter((item) => item.courseId === course.id).length,
    ]),
  ];
  const escaped = rows.map((row) => row.map((cell) => `"${String(cell ?? "").replaceAll('"', '""')}"`).join(","));
  return `\uFEFF${escaped.join("\n")}`;
}

function exportEvaluationMatrixCsv(db, planVersionId) {
  const view = buildPlanView(db, planVersionId);
  const courseById = new Map(view.courses.map((item) => [item.id, item]));
  return csv([
    ["指标点", "支撑课程代码", "支撑课程名称", "培养方案支撑强度", "参与达成评价", "评价权重", "配置来源"],
    ...view.evaluationLinks.map((item) => {
      const course = courseById.get(item.courseId);
      return [
        item.indicatorCode,
        course?.code || "",
        course?.name || "",
        item.level,
        item.evaluationSelected ? "是" : "否",
        item.evaluationSelected ? `${round(item.evaluationWeight * 100)}%` : "0%",
        item.evaluationSource,
      ];
    }),
  ]);
}

function buildEvaluationMatrixWorkbookData(db, planVersionId) {
  const view = buildPlanView(db, planVersionId);
  const courseById = new Map(view.courses.map((item) => [item.id, item]));
  return {
    plan: view.plan,
    exportedAt: new Date().toLocaleString("zh-CN", { hour12: false }),
    requirements: view.requirements.map((requirement) => ({
      code: requirement.code,
      name: requirement.name,
      desc: requirement.desc || "",
      indicators: view.indicators
        .filter((indicator) => indicator.requirementId === requirement.id)
        .map((indicator) => {
          const candidates = view.evaluationLinks
            .filter((item) => item.indicatorId === indicator.id)
            .map((item) => {
              const course = courseById.get(item.courseId) || {};
              return {
                code: course.code || "",
                name: course.name || "",
                category: course.category || "",
                selectionType: course.selectionType || "",
                selectionOptions: course.selectionOptions || [],
                level: item.level || "",
                selected: item.evaluationSelected === true,
                weight: item.evaluationSelected === true ? round(item.evaluationWeight) : 0,
                source: item.evaluationSource || "",
              };
            })
            .sort((a, b) => a.code.localeCompare(b.code, "zh-CN", { numeric: true }));
          const selectedCourses = candidates.filter((item) => item.selected);
          return {
            code: indicator.code,
            desc: indicator.desc || "",
            selectedWeight: round(selectedCourses.reduce((sum, item) => sum + item.weight, 0)),
            selectedCourses,
            candidateCourses: candidates,
          };
        }),
    })),
  };
}

function exportEvaluationMatrixXlsx(db, planVersionId) {
  const payload = buildEvaluationMatrixWorkbookData(db, planVersionId);
  const script = path.join(APP_ROOT, "scripts", "export_evaluation_matrix.py");
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.PYTHON || "python", [script], {
      cwd: APP_ROOT,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const output = [];
    const errors = [];
    child.stdout.on("data", (chunk) => output.push(chunk));
    child.stderr.on("data", (chunk) => errors.push(chunk));
    child.on("error", (error) => reject(new Error(`无法启动Excel导出程序：${error.message}`)));
    child.on("close", (code) => {
      if (code !== 0) {
        return reject(new Error(`Excel导出失败：${Buffer.concat(errors).toString("utf8") || `退出码${code}`}`));
      }
      return resolve(Buffer.concat(output));
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

function csv(rows) {
  const escaped = rows.map((row) =>
    row.map((cell) => `"${String(cell ?? "").replaceAll('"', '""')}"`).join(","),
  );
  return `\uFEFF${escaped.join("\n")}`;
}

function matchesCohort(item, cohortYear) {
  if (!cohortYear) return true;
  const years = (item.cohortYears || []).map(Number).filter(Number.isFinite);
  return years.length === 0 || years.includes(Number(cohortYear));
}

function evidenceForRequirement(db, planVersionId, requirementCode, cohortYear = "") {
  const view = buildPlanView(db, planVersionId);
  const indicatorIds = new Set(
    view.indicators
      .filter((item) => item.code.split(".")[0] === String(requirementCode))
      .map((item) => item.id),
  );
  const courseIds = new Set(
    view.links.filter((item) => indicatorIds.has(item.indicatorId)).map((item) => item.courseId),
  );
  return (db.evidence || []).filter(
    (item) =>
      item.planVersionId === planVersionId &&
      matchesCohort(item, cohortYear) &&
      (item.category === "培养方案" ||
        courseIds.has(item.courseId) ||
        (item.requirementCodes || []).map(String).includes(String(requirementCode))),
  );
}

function exportEvidenceCsv(db, planVersionId, requirementCode = "", cohortYear = "") {
  const evidence = requirementCode
    ? evidenceForRequirement(db, planVersionId, requirementCode, cohortYear)
    : (db.evidence || []).filter(
        (item) => item.planVersionId === planVersionId && matchesCohort(item, cohortYear),
      );
  const courseById = new Map((db.courses || []).map((item) => [item.id, item]));
  return csv([
    ["课程代码", "课程名称", "资料类别", "文件名称", "文件类型", "适用年级", "毕业要求", "指标点", "来源", "文件路径"],
    ...evidence.map((item) => {
      const course = courseById.get(item.courseId);
      return [
        course?.code || "",
        item.courseName || course?.name || "",
        item.materialType || item.category,
        item.name,
        item.type,
        (item.cohortYears || []).join("/"),
        (item.requirementCodes || []).join("/"),
        (item.indicatorCodes || []).join("/"),
        item.sourceOrigin || "",
        item.path || item.storagePath || "",
      ];
    }),
  ]);
}

function readJsonBody(req, maxBytes = MAX_UPLOAD_BYTES * 1.45) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("上传内容超过30MB限制"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new Error("上传请求格式无效"));
      }
    });
    req.on("error", reject);
  });
}

function safeSegment(value) {
  return String(value || "")
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "-")
    .replace(/\.+$/g, "")
    .trim()
    .slice(0, 100);
}

function evidenceSupportForCourse(db, planVersionId, courseId) {
  const view = buildPlanView(db, planVersionId);
  const links = view.links.filter((item) => item.courseId === courseId);
  return {
    indicatorCodes: [...new Set(links.map((item) => item.indicatorCode))].sort((a, b) =>
      a.localeCompare(b, "zh-CN", { numeric: true }),
    ),
    requirementCodes: [...new Set(links.map((item) => item.indicatorCode.split(".")[0]))].sort(
      (a, b) => Number(a) - Number(b),
    ),
  };
}

function saveUploadedEvidence(db, payload) {
  const allowedExtensions = new Set([
    ".docx",
    ".doc",
    ".pdf",
    ".xlsx",
    ".xls",
    ".xlsm",
    ".pptx",
    ".zip",
    ".png",
    ".jpg",
    ".jpeg",
    ".txt",
    ".csv",
  ]);
  const plan = db.planVersions.find((item) => item.id === payload.planVersionId);
  const course = db.courses.find((item) => item.id === payload.courseId);
  const user = (db.users || []).find((item) => item.id === payload.userId);
  if (!plan || plan.majorId !== "m-me") throw new Error("当前仅支持机自专业培养方案资料上传");
  if (!course || course.planVersionId !== payload.planVersionId) throw new Error("请选择当前培养方案中的课程");
  if (!user) throw new Error("无法识别当前登录用户");
  const role = (db.roles || []).find((item) => item.id === user.roleId);
  if (!role?.permissions?.includes("evidence.upload")) throw new Error("当前用户没有课程资料上传权限");
  if (user.roleId === "role-teacher") {
    const assignment = (db.courseAssignments || []).find(
      (item) =>
        item.teacherId === user.teacherId &&
        item.courseId === course.id &&
        item.planVersionId === plan.id &&
        item.active !== false,
    );
    if (!assignment) throw new Error("该课程不在当前教师负责范围内");
  }
  if (!course.inSupportMatrix) {
    throw new Error("该课程不在培养方案支撑矩阵中，不能归档指标点评价资料");
  }
  if (course.archiveRequired !== true) {
    throw new Error("该课程未设置建立课程档案");
  }
  const originalName = path.basename(String(payload.fileName || ""));
  const extension = path.extname(originalName).toLowerCase();
  if (!allowedExtensions.has(extension)) throw new Error("不支持该文件类型");
  const buffer = Buffer.from(String(payload.dataBase64 || ""), "base64");
  if (!buffer.length) throw new Error("上传文件为空");
  if (buffer.length > MAX_UPLOAD_BYTES) throw new Error("单个文件不能超过30MB");
  const materialType = safeSegment(payload.materialType || "其他支撑材料") || "其他支撑材料";
  const folder = path.join(UPLOAD_DIR, safeSegment(plan.id), safeSegment(course.id), materialType);
  fs.mkdirSync(folder, { recursive: true });
  const storedName = `${Date.now()}-${safeSegment(path.basename(originalName, extension))}${extension}`;
  const fullPath = path.join(folder, storedName);
  fs.writeFileSync(fullPath, buffer);
  const support = evidenceSupportForCourse(db, plan.id, course.id);
  const item = {
    id: `ev-upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    planVersionId: plan.id,
    courseId: course.id,
    courseName: course.name,
    category: "用户上传资料",
    materialType,
    name: originalName,
    storagePath: path.relative(APP_ROOT, fullPath),
    path: "",
    type: extension.slice(1).toUpperCase(),
    size: buffer.length,
    updatedAt: new Date().toISOString(),
    requirementCodes: support.requirementCodes,
    indicatorCodes: support.indicatorCodes,
    cohortYears: payload.cohortYear ? [Number(payload.cohortYear)] : [],
    recordCount: 0,
    sourceOrigin: "系统上传",
    uploadedByUserId: user.id,
    uploadedByName: user.name,
    note: String(payload.note || "").slice(0, 500),
    isUploaded: true,
    readOnly: false,
  };
  db.evidence.push(item);
  writeDb(db);
  return item;
}

function saveCourseConfiguration(db, payload) {
  const user = (db.users || []).find((item) => item.id === payload.userId);
  const role = (db.roles || []).find((item) => item.id === user?.roleId);
  if (!user || !role?.permissions?.includes("course.configure")) {
    throw new Error("当前用户没有课程责任配置权限");
  }
  const plan = (db.planVersions || []).find((item) => item.id === payload.planVersionId);
  const course = (db.courses || []).find((item) => item.id === payload.courseId);
  if (!plan || !course || course.planVersionId !== plan.id) throw new Error("请选择当前培养方案中的课程");
  if (!course.inSupportMatrix) {
    throw new Error("该课程不在培养方案支撑矩阵中，不能配置指标评价课程档案");
  }
  const teacherId = String(payload.teacherId || "");
  const teacher = teacherId ? (db.teachers || []).find((item) => item.id === teacherId) : null;
  if (teacherId && !teacher) throw new Error("所选教师不存在");
  const archiveRequired = course.archiveEligible === true && payload.archiveRequired === true;
  if (payload.archiveRequired === true && course.archiveEligible !== true) {
    throw new Error("只有参与毕业要求评价的支撑课程可以建立课程档案");
  }

  db.courseAssignments = (db.courseAssignments || []).filter(
    (item) => !(item.planVersionId === plan.id && item.courseId === course.id),
  );
  let assignment = null;
  if (teacher) {
    assignment = {
      id: `tca-config-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      teacherId: teacher.id,
      courseId: course.id,
      planVersionId: plan.id,
      assignmentRole: "课程负责教师",
      sourceType: "专业负责人分配",
      sourcePath: "",
      status: "已确认",
      active: true,
      permissions: ["course.evaluate", "evidence.upload", "archive.maintain"],
      updatedByUserId: user.id,
      updatedAt: new Date().toISOString(),
    };
    db.courseAssignments.push(assignment);
  }
  course.archiveRequired = archiveRequired;
  course.archiveConfiguredByUserId = user.id;
  course.archiveConfiguredAt = new Date().toISOString();
  writeDb(db);
  return { assignment, course };
}

function saveEvaluationConfiguration(db, payload) {
  const user = (db.users || []).find((item) => item.id === payload.userId);
  const role = (db.roles || []).find((item) => item.id === user?.roleId);
  if (!user || !role?.permissions?.includes("evaluation.configure")) {
    throw new Error("只有专业负责人可以配置指标点评价课程与权重");
  }
  const plan = (db.planVersions || []).find((item) => item.id === payload.planVersionId);
  const indicator = (db.indicators || []).find((item) => item.id === payload.indicatorId);
  if (!plan || !indicator || indicator.participatesInAttainment === false) {
    throw new Error("请选择当前培养方案中的评价指标点");
  }
  const view = buildPlanView(db, plan.id);
  if (!view.indicators.some((item) => item.id === indicator.id)) {
    throw new Error("指标点不属于当前培养方案");
  }
  const candidates = view.links.filter((item) => item.indicatorId === indicator.id);
  const candidateCourseIds = new Set(candidates.map((item) => item.courseId));
  const entries = Array.isArray(payload.entries) ? payload.entries : [];
  if (entries.some((item) => !candidateCourseIds.has(String(item.courseId || "")))) {
    throw new Error("评价课程必须来自该指标点的培养方案支撑课程");
  }
  const entryByCourse = new Map(entries.map((item) => [String(item.courseId || ""), item]));
  const configuredAt = new Date().toISOString();
  const rows = candidates.map((link) => {
    const entry = entryByCourse.get(link.courseId) || {};
    const selected = entry.selected === true;
    const weight = selected ? Number(entry.weight) : 0;
    if (selected && (!Number.isFinite(weight) || weight <= 0 || weight > 1)) {
      throw new Error("已选评价课程的权重必须大于0且不超过100%");
    }
    return {
      id: `em-${link.id}`,
      planVersionId: plan.id,
      supportMatrixId: link.id,
      courseId: link.courseId,
      indicatorId: indicator.id,
      indicatorCode: indicator.code,
      selected,
      weight: selected ? round(weight) : 0,
      source: "专业负责人配置",
      defaultReason: "",
      configuredByUserId: user.id,
      configuredAt,
    };
  });
  const selectedRows = rows.filter((item) => item.selected);
  const weightTotal = selectedRows.reduce((sum, item) => sum + item.weight, 0);
  if (selectedRows.length && Math.abs(weightTotal - 1) > 0.001) {
    throw new Error(`已选评价课程权重合计必须为100%，当前为${round(weightTotal * 100)}%`);
  }
  db.evaluationMatrix = (db.evaluationMatrix || []).filter(
    (item) => !(item.planVersionId === plan.id && item.indicatorId === indicator.id),
  );
  db.evaluationMatrix.push(...rows);
  writeDb(db);
  return { indicator, entries: rows };
}

function safeWorkspaceFile(relativePath) {
  if (!relativePath || path.isAbsolute(relativePath)) return null;
  const fullPath = path.resolve(WORKSPACE_ROOT, relativePath);
  const relative = path.relative(WORKSPACE_ROOT, fullPath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) return null;
  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) return null;
  return fullPath;
}

function safeWorkspaceDirectory(relativePath) {
  if (!relativePath || path.isAbsolute(relativePath)) return null;
  const fullPath = path.resolve(WORKSPACE_ROOT, relativePath);
  const relative = path.relative(WORKSPACE_ROOT, fullPath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) return null;
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isDirectory()) return null;
  return fullPath;
}

function openWorkspaceDirectory(relativePath) {
  const fullPath = safeWorkspaceDirectory(relativePath);
  if (!fullPath) throw new Error("文件夹不存在或路径不允许访问");
  if (process.platform !== "win32") throw new Error("当前运行环境不支持打开本地文件夹");
  const child = spawn("explorer.exe", [fullPath], {
    detached: true,
    stdio: "ignore",
  });
  child.unref();
  return { name: path.basename(fullPath), path: relativePath };
}

function serveWorkspaceFile(res, relativePath) {
  const fullPath = safeWorkspaceFile(relativePath);
  if (!fullPath) return send(res, 404, { error: "文件不存在或路径不允许访问" });
  const fileName = path.basename(fullPath);
  res.writeHead(200, {
    "Content-Type": mimeTypes[path.extname(fullPath).toLowerCase()] || "application/octet-stream",
    "Content-Length": fs.statSync(fullPath).size,
    "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
  });
  fs.createReadStream(fullPath).pipe(res);
}

function serveEvidenceFile(res, db, evidenceId) {
  const item = (db.evidence || []).find((row) => row.id === evidenceId);
  if (!item) return send(res, 404, { error: "支撑材料不存在" });
  if (!item.isUploaded) return serveWorkspaceFile(res, item.path);
  const fullPath = path.resolve(APP_ROOT, item.storagePath || "");
  const relative = path.relative(UPLOAD_DIR, fullPath);
  if (relative.startsWith("..") || path.isAbsolute(relative) || !fs.existsSync(fullPath)) {
    return send(res, 404, { error: "上传文件不存在" });
  }
  res.writeHead(200, {
    "Content-Type": mimeTypes[path.extname(fullPath).toLowerCase()] || "application/octet-stream",
    "Content-Length": fs.statSync(fullPath).size,
    "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(item.name)}`,
  });
  fs.createReadStream(fullPath).pipe(res);
}

async function handleApi(req, res, parsed) {
  const db = readDb();
  const pathname = parsed.pathname;
  const selectedPlanId = parsed.query.planVersionId || db.meta.focusPlanVersionId || "p2022";

  if (req.method === "GET" && pathname === "/api/data") {
    return send(res, 200, {
      ...db,
      selectedPlanId,
      planView: buildPlanView(db, selectedPlanId),
    });
  }
  if (req.method === "GET" && pathname === "/api/matrix.csv") {
    return send(
      res,
      200,
      exportMatrixCsv(db, selectedPlanId),
      "text/csv; charset=utf-8",
      { "Content-Disposition": "attachment; filename=2022-attainment-support-matrix-1-12.csv" },
    );
  }
  if (req.method === "GET" && pathname === "/api/evaluation-matrix.csv") {
    return send(
      res,
      200,
      exportEvaluationMatrixCsv(db, selectedPlanId),
      "text/csv; charset=utf-8",
      { "Content-Disposition": "attachment; filename=indicator-evaluation-matrix.csv" },
    );
  }
  if (req.method === "GET" && pathname === "/api/evaluation-matrix.xlsx") {
    const workbook = await exportEvaluationMatrixXlsx(db, selectedPlanId);
    return send(
      res,
      200,
      workbook,
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      {
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent("指标点评价课程与权重配置.xlsx")}`,
        "Content-Length": workbook.length,
      },
    );
  }
  if (req.method === "GET" && pathname === "/api/file") {
    return serveWorkspaceFile(res, parsed.query.path);
  }
  if (req.method === "GET" && pathname === "/api/evidence/file") {
    return serveEvidenceFile(res, db, parsed.query.id);
  }
  if (req.method === "GET" && pathname === "/api/evidence.csv") {
    return send(
      res,
      200,
      exportEvidenceCsv(
        db,
        selectedPlanId,
        parsed.query.requirementCode || "",
        parsed.query.cohortYear || "",
      ),
      "text/csv; charset=utf-8",
      { "Content-Disposition": "attachment; filename=mechanical-engineering-evidence-index.csv" },
    );
  }
  if (req.method === "POST" && pathname === "/api/open-folder") {
    const payload = await readJsonBody(req, 16 * 1024);
    const folder = openWorkspaceDirectory(String(payload.path || ""));
    return send(res, 200, { ok: true, folder });
  }
  if (req.method === "POST" && pathname === "/api/evidence/upload") {
    const payload = await readJsonBody(req);
    const evidence = saveUploadedEvidence(db, payload);
    return send(res, 201, { ok: true, evidence });
  }
  if (req.method === "POST" && pathname === "/api/course-configuration") {
    const payload = await readJsonBody(req, 64 * 1024);
    const result = saveCourseConfiguration(db, payload);
    return send(res, 200, { ok: true, ...result });
  }
  if (req.method === "POST" && pathname === "/api/evaluation-configuration") {
    const payload = await readJsonBody(req, 128 * 1024);
    const result = saveEvaluationConfiguration(db, payload);
    return send(res, 200, { ok: true, ...result });
  }
  if (req.method === "POST" && pathname === "/api/reset") {
    writeDb(clone(sourceSeed));
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: "API not found" });
}

function serveStatic(res, pathname) {
  const requested = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.resolve(PUBLIC_DIR, `.${requested}`);
  const relative = path.relative(PUBLIC_DIR, filePath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    return send(res, 403, "Forbidden", "text/plain; charset=utf-8");
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    return send(res, 404, "Not found", "text/plain; charset=utf-8");
  }
  res.writeHead(200, {
    "Content-Type": mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream",
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url, true);
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    });
    return res.end();
  }
  try {
    if (parsed.pathname.startsWith("/api/")) return await handleApi(req, res, parsed);
    return serveStatic(res, parsed.pathname);
  } catch (error) {
    console.error(error);
    return send(res, 500, { error: error.message });
  }
});

ensureDb();
server.listen(PORT, () => {
  console.log(`专业认证达成评价平台已启动：http://localhost:${PORT}`);
});
