const fs = require("fs");
const path = require("path");

const db = JSON.parse(fs.readFileSync("accreditation-system/data/db.json", "utf8"));
const root = process.cwd();

const parents = [];
function walkDirs(dir, depth = 0) {
  if (depth > 5) return;
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const full = path.join(dir, entry.name);
    if (entry.name.includes("有关材料")) {
      parents.push(full);
    }
    walkDirs(full, depth + 1);
  }
}

walkDirs(root);

const courseDirs = [];
for (const parent of parents) {
  let entries = [];
  try {
    entries = fs.readdirSync(parent, { withFileTypes: true });
  } catch {
    continue;
  }
  for (const entry of entries) {
    if (entry.isDirectory() && /^\s*\d+[.、\s-]*\S+/.test(entry.name) && !/^\s*\d{4}\s*$/.test(entry.name)) {
      courseDirs.push({
        name: entry.name.replace(/^\s*\d+[.、\s-]*/, "").trim(),
        path: path.join(parent, entry.name),
      });
    }
  }
}

function norm(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[（）()\s·.、\-—_]/g, "")
    .replace(/1/g, "i")
    .replace(/2/g, "ii")
    .replace(/及应用/g, "")
    .replace(/与编程/g, "")
    .replace(/有限元及应用/g, "有限元分析")
    .replace(/认识实习/g, "专业认识")
    .replace(/计算方法/g, "工程计算方法")
    .replace(/cadcamcae/g, "机械系统性能分析")
    .replace(/微机原理/g, "单片机原理");
}

const alias = {
  工程图学基础I: ["工程图学基础1", "工程制图I（上）"],
  机械制图及计算机辅助设计: ["工程制图I（下）", "机械制图及计算机辅助设计"],
  单片机原理及应用: ["微机原理及应用", "单片机原理及应用"],
  机械结构有限元分析: ["机械结构有限元分析", "机械结构有限元及应用"],
  专业综合实验: ["专业综合实验", "专业综合实验I", "专业综合实验II"],
  专业认识: ["专业认识", "认识实习"],
  机械工程训练: ["机械工程训练", "金工实习"],
  电工电子实习: ["电工电子实习"],
  机械工程材料: ["机械工程材料"],
};

const cohortKeyword = /(^|[^0-9])(22级|2022级)([^0-9]|$)|机自22\d{2}|202215\d{6}|202271\d{6}/;

function fileHitCount(dir) {
  let count = 0;
  const samples = [];
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (cohortKeyword.test(entry.name) || cohortKeyword.test(full)) {
          count += 1;
          if (samples.length < 3) samples.push(path.relative(root, full));
        }
        stack.push(full);
      } else if (/\.(pdf|docx?|xlsx?|xlsm|pptx?|zip|rar|gxw|gtx)$/i.test(entry.name)) {
        if (cohortKeyword.test(entry.name) || cohortKeyword.test(full)) {
          count += 1;
          if (samples.length < 3) samples.push(path.relative(root, full));
        }
      }
    }
  }
  return { count, samples };
}

function matches(courseName, dirName) {
  const candidates = [courseName, ...(alias[courseName] || [])].map(norm);
  const dir = norm(dirName);
  return candidates.some((candidate) => candidate && (dir === candidate || dir.includes(candidate) || candidate.includes(dir)));
}

const required = db.courses
  .filter((course) => course.planVersionId === "p2022" && course.archiveRequired)
  .sort((a, b) => (a.sequence || 0) - (b.sequence || 0));

const results = required.map((course) => {
  const dirs = courseDirs.filter((dir) => matches(course.name, dir.name));
  let hit = 0;
  const samples = [];
  for (const dir of dirs) {
    const current = fileHitCount(dir.path);
    hit += current.count;
    samples.push(...current.samples);
  }
  return {
    序号: course.sequence,
    课程代码: course.code,
    课程名称: course.name,
    课程性质: course.category,
    是否找到课程档案目录: dirs.length ? "是" : "否",
    匹配目录数: dirs.length,
    是否有22级材料信号: hit > 0 ? "是" : "否",
    "22级命中数": hit,
    匹配路径: dirs.map((dir) => dir.path).join("；"),
    示例22级文件: samples.slice(0, 3).join("；"),
  };
});

const missingDir = results.filter((row) => row.是否找到课程档案目录 === "否");
const missing22 = results.filter((row) => row.是否有22级材料信号 === "否");

function toCsv(rows) {
  if (!rows.length) return "";
  const headers = Object.keys(rows[0]);
  const escape = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  return `\uFEFF${[headers.map(escape).join(","), ...rows.map((row) => headers.map((header) => escape(row[header])).join(","))].join("\n")}`;
}

fs.writeFileSync("机自2022级课程档案缺失检查.csv", toCsv(results), "utf8");

console.log(JSON.stringify({
  requiredCount: required.length,
  courseDirMissingCount: missingDir.length,
  no22SignalCount: missing22.length,
  missingDir,
  missing22,
}, null, 2));
