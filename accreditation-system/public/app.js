const state = {
  data: null,
  page: "dashboard",
  selectedPlanId: "p2022",
  selectedUserId: localStorage.getItem("demoUserId") || "u-system-admin",
  selectedCohortYear: Number(localStorage.getItem("demoCohortYear")) || 2022,
  courseFilter: "",
  curriculumRequirementType: "all",
  matrixFilter: "",
  matrixRequirementId: "all",
  evaluationRequirementId: "gr-1",
  evaluationIndicatorId: "",
  evaluationConfigurationStatus: "",
  courseEvaluationFilter: "",
  materialFilter: "",
  materialCourseId: "all",
  materialType: "all",
  materialArchiveType: "all",
  materialPage: 1,
  reviewRequirementId: "gr-1",
  reviewFilter: "",
  reviewPage: 1,
  uploadStatus: "",
  drillRequirementId: "gr-1",
  drillIndicatorId: "all",
  selectedCourseId: "",
  courseConfigurationFilter: "",
  courseConfigurationScope: "all",
  courseConfigurationStatus: "",
};

const pages = [
  { key: "dashboard", title: "达成评价驾驶舱", sub: "培养方案、12项毕业要求、课程评价与支撑材料总览", permission: "dashboard.view" },
  { key: "tasks", title: "我的工作台", sub: "教师查看本人负责课程并维护评价与课程档案，管理角色处理审核任务", permission: "task.view" },
  { key: "majors", title: "专业认证台账", sub: "三个专业的认证建设与培养方案接入状态", permission: "major.view" },
  { key: "plans", title: "培养方案管理", sub: "多版本培养方案、适用年级、生命周期与修订继承关系", permission: "plan.view" },
  { key: "requirements", title: "毕业要求与指标点", sub: "认证毕业要求1-12及其可评价指标点", permission: "requirement.view" },
  { key: "curriculum", title: "课程体系", sub: "培养方案课程性质、学分、学时、开课学期与分类统计", permission: "curriculum.view" },
  { key: "matrix", title: "课程支撑矩阵", sub: "培养方案全部矩阵课程对34个指标点的 H/M/L 原始支撑关系", permission: "matrix.view" },
  { key: "evaluationConfiguration", title: "指标点评价配置", sub: "从支撑课程中选择实际评价课程并设置指标点汇总权重", permission: "evaluation.view" },
  { key: "courseConfiguration", title: "课程责任与档案", sub: "分配课程负责教师并设置需要建立课程档案的课程", permission: "course.configure" },
  { key: "courseEvaluation", title: "课程达成评价", sub: "课程评价结果、评价年级、数据质量与原始评价表", permission: ["course.evaluate", "course.review"] },
  { key: "attainment", title: "毕业要求分析", sub: "由课程评价汇总指标点与毕业要求的阶段达成情况", permission: ["attainment.calculate", "attainment.review"] },
  { key: "materials", title: "课程资料管理", sub: "按课程归档大纲、考核、学生成果、评价和持续改进资料", permission: "matrix.view" },
  { key: "review", title: "评审材料查询", sub: "按毕业要求汇集课程、评价结果与全部支撑材料", permission: "evidence.review" },
  { key: "improvement", title: "持续改进", sub: "问题识别、原因分析、改进措施、责任落实与效果验证", permission: ["improvement.manage", "improvement.supervise"] },
  { key: "reports", title: "报告导出", sub: "导出支撑矩阵、材料索引和毕业要求评审资料目录", permission: ["report.export", "report.approve"] },
  { key: "sources", title: "数据来源", sub: "培养方案、课程大纲、评价资料及其导入质量", permission: "source.view" },
  { key: "access", title: "用户角色管理", sub: "四类内部角色、教师课程分配和数据范围", permission: "user.manage" },
  { key: "courseDetail", title: "课程目标与支撑材料", sub: "课程目标、指标点映射、评价结果和原始材料", permission: "matrix.view", nav: false },
];

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

async function api(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

async function load() {
  state.data = await api(`/api/data?planVersionId=${encodeURIComponent(state.selectedPlanId)}`);
  state.selectedPlanId = state.data.selectedPlanId;
  syncSelectedCohort();
  if (!state.data.users.some((user) => user.id === state.selectedUserId)) state.selectedUserId = "u-system-admin";
  renderRoleSelector();
  renderPlanSelector();
  renderCohortSelector();
  renderNav();
  render();
}

async function reloadPlan() {
  state.data = await api(`/api/data?planVersionId=${encodeURIComponent(state.selectedPlanId)}`);
  syncSelectedCohort();
  renderPlanSelector();
  renderCohortSelector();
  render();
}

function currentPlan() {
  return state.data.planVersions.find((item) => item.id === state.selectedPlanId);
}

function currentMajor() {
  const plan = currentPlan();
  return state.data.majors.find((item) => item.id === plan?.majorId);
}

function currentRole() {
  return state.data.roles.find((role) => role.id === currentUser()?.roleId) || state.data.roles[0];
}

function availableCohorts() {
  const rows = state.data.cohorts
    .filter((item) => item.planVersionId === state.selectedPlanId)
    .sort((a, b) => Number(a.gradeYear) - Number(b.gradeYear));
  if (rows.length) return rows;
  const plan = currentPlan();
  if (!plan?.gradeStart || !plan?.gradeEnd) return [];
  return Array.from({ length: plan.gradeEnd - plan.gradeStart + 1 }, (_, index) => ({
    id: `derived-${plan.gradeStart + index}`,
    planVersionId: plan.id,
    gradeYear: plan.gradeStart + index,
    name: `${plan.gradeStart + index}级`,
    status: "待配置",
  }));
}

function syncSelectedCohort() {
  const cohorts = availableCohorts();
  if (!cohorts.some((item) => Number(item.gradeYear) === Number(state.selectedCohortYear))) {
    state.selectedCohortYear = Number(cohorts[0]?.gradeYear || currentPlan()?.gradeStart || 2022);
  }
  localStorage.setItem("demoCohortYear", String(state.selectedCohortYear));
}

function currentUser() {
  return state.data.users.find((user) => user.id === state.selectedUserId) || state.data.users[0];
}

function currentTeacher() {
  const teacherId = currentUser()?.teacherId;
  return teacherId ? state.data.teachers.find((item) => item.id === teacherId) : null;
}

function currentCourseAssignments() {
  const teacher = currentTeacher();
  if (!teacher) return [];
  return (state.data.courseAssignments || []).filter(
    (item) =>
      item.teacherId === teacher.id &&
      item.planVersionId === state.selectedPlanId &&
      item.active !== false,
  );
}

function assignedCourseIds() {
  return new Set(currentCourseAssignments().map((item) => item.courseId));
}

function canManageCourse(courseId) {
  return currentRole()?.id !== "role-teacher" || assignedCourseIds().has(courseId);
}

function can(permission) {
  return currentRole()?.permissions.includes(permission) || false;
}

function hasPermission(permission) {
  return Array.isArray(permission) ? permission.some((item) => can(item)) : can(permission);
}

function canOpenPage(pageKey) {
  const page = pages.find((item) => item.key === pageKey);
  return page ? hasPermission(page.permission) : false;
}

function renderRoleSelector() {
  const selector = $("#roleSelector");
  selector.innerHTML = state.data.roles
    .map((role) => {
      const users = state.data.users.filter((user) => user.roleId === role.id);
      if (!users.length) return "";
      return `<optgroup label="${escapeHtml(role.name)}">${users
        .map((user) => `<option value="${escapeHtml(user.id)}" ${user.id === state.selectedUserId ? "selected" : ""}>${escapeHtml(user.name)} · ${escapeHtml(user.account)}</option>`)
        .join("")}</optgroup>`;
    })
    .join("");
  selector.onchange = (event) => {
    state.selectedUserId = event.target.value;
    localStorage.setItem("demoUserId", state.selectedUserId);
    state.materialCourseId = "all";
    state.materialPage = 1;
    state.selectedCourseId = "";
    state.courseConfigurationFilter = "";
    state.courseConfigurationScope = "all";
    state.courseConfigurationStatus = "";
    state.evaluationConfigurationStatus = "";
    if (!canOpenPage(state.page)) state.page = "dashboard";
    renderRoleSelector();
    renderPlanSelector();
    renderNav();
    render();
  };
  const role = currentRole();
  const user = currentUser();
  $("#roleScopeLabel").textContent = `当前用户 · ${user?.name || role.name}`;
  $("#roleScopeValue").textContent = `${role.name} · ${role.scope}`;
}

function renderPlanSelector() {
  const selector = $("#planSelector");
  const sortedPlans = [...state.data.planVersions].sort((a, b) => {
    if (a.majorId === "m-me" && b.majorId !== "m-me") return -1;
    if (a.majorId !== "m-me" && b.majorId === "m-me") return 1;
    return String(a.versionNo).localeCompare(String(b.versionNo), "zh-CN", { numeric: true });
  });
  selector.innerHTML = sortedPlans
    .map((plan) => {
      const major = state.data.majors.find((item) => item.id === plan.majorId);
      return `<option value="${escapeHtml(plan.id)}" ${plan.id === state.selectedPlanId ? "selected" : ""}>${escapeHtml(major?.shortName || major?.name)} · ${escapeHtml(plan.name)}</option>`;
    })
    .join("");
  selector.onchange = async (event) => {
    state.selectedPlanId = event.target.value;
    state.matrixRequirementId = "all";
    state.evaluationRequirementId = "gr-1";
    state.evaluationIndicatorId = "";
    state.evaluationConfigurationStatus = "";
    state.courseFilter = "";
    state.curriculumRequirementType = "all";
    state.matrixFilter = "";
    state.courseEvaluationFilter = "";
    state.materialFilter = "";
    state.materialCourseId = "all";
    state.materialType = "all";
    state.materialArchiveType = "all";
    state.materialPage = 1;
    state.reviewRequirementId = "gr-1";
    state.reviewFilter = "";
    state.reviewPage = 1;
    state.drillRequirementId = "gr-1";
    state.drillIndicatorId = "all";
    state.selectedCourseId = "";
    state.courseConfigurationFilter = "";
    state.courseConfigurationScope = "all";
    state.courseConfigurationStatus = "";
    if (state.page === "courseDetail") state.page = "dashboard";
    await reloadPlan();
    renderNav();
  };
  $("#exportMatrix").href = `/api/matrix.csv?planVersionId=${encodeURIComponent(state.selectedPlanId)}`;
  $("#exportMatrix").hidden = !can("report.export");
}

function renderCohortSelector() {
  const selector = $("#cohortSelector");
  const cohorts = availableCohorts();
  selector.innerHTML = cohorts
    .map((item) => `<option value="${item.gradeYear}" ${Number(item.gradeYear) === Number(state.selectedCohortYear) ? "selected" : ""}>${escapeHtml(item.name || `${item.gradeYear}级`)}</option>`)
    .join("");
  selector.disabled = cohorts.length === 0;
  selector.onchange = (event) => {
    state.selectedCohortYear = Number(event.target.value);
    localStorage.setItem("demoCohortYear", String(state.selectedCohortYear));
    state.reviewPage = 1;
    render();
  };
}

function renderNav() {
  $("#nav").innerHTML = pages
    .filter((page) => page.nav !== false && hasPermission(page.permission))
    .map(
      (page) => `
        <button class="nav-item ${state.page === page.key ? "active" : ""}" data-page="${page.key}">
          <span>${page.title}</span>
        </button>`,
    )
    .join("");
  $("#nav").onclick = (event) => {
    const button = event.target.closest("[data-page]");
    if (!button) return;
    state.page = button.dataset.page;
    renderNav();
    render();
  };
}

function render() {
  const page = pages.find((item) => item.key === state.page) || pages[0];
  $("#pageTitle").textContent = page.title;
  $("#pageSub").textContent = page.sub;
  const views = {
    dashboard,
    tasks,
    majors,
    plans,
    requirements,
    curriculum,
    matrix,
    evaluationConfiguration,
    courseConfiguration,
    courseEvaluation,
    attainment,
    materials,
    review,
    improvement,
    reports,
    sources,
    access,
    courseDetail,
  };
  $("#content").innerHTML = hasPermission(page.permission) ? views[state.page]() : accessDenied();
  bindPageEvents();
}

function accessDenied() {
  return `<section class="empty-state"><div class="empty-symbol">!</div><h2>当前角色无权访问</h2><p>${escapeHtml(currentRole().name)}的数据范围为“${escapeHtml(currentRole().scope)}”。请切换到具有相应权限的角色。</p></section>`;
}

function emptyPlanState() {
  const major = currentMajor();
  const plan = currentPlan();
  return `
    <section class="empty-state">
      <div class="empty-symbol">◫</div>
      <h2>${escapeHtml(major?.name)} · ${escapeHtml(plan?.name)}尚未配置业务数据</h2>
      <p>该版本已建立独立接口，发布课程体系、毕业要求和支撑矩阵后，可继续上传课程大纲、评价资料并开展达成计算。当前阶段重点完成机自专业2022版培养方案。</p>
    </section>`;
}

function dashboard() {
  const view = state.data.planView;
  if (!view.requirements.length) return emptyPlanState();
  const stats = view.stats;
  const major = currentMajor();
  const requirementRows = view.requirements.map((requirement) => {
    const indicators = view.indicators.filter((item) => item.requirementId === requirement.id);
    const indicatorIds = new Set(indicators.map((item) => item.id));
    const links = view.links.filter((item) => indicatorIds.has(item.indicatorId));
    const courseCount = new Set(links.map((item) => item.courseId)).size;
    return `<tr>
      <td class="code-cell">${escapeHtml(requirement.code)}</td>
      <td><strong>${escapeHtml(requirement.name)}</strong><span class="cell-note">${escapeHtml(requirement.desc)}</span></td>
      <td>${indicators.length}</td>
      <td>${courseCount}</td>
      <td><span class="status ok">已导入</span></td>
    </tr>`;
  });

  return `
    <div class="context-bar">
      <div><span class="context-label">当前专业</span><strong>${escapeHtml(major.name)}</strong></div>
      <div><span class="context-label">培养方案</span><strong>${escapeHtml(view.plan.name)}</strong></div>
      <div><span class="context-label">适用年级</span><strong>${view.plan.gradeStart}-${view.plan.gradeEnd} 级</strong></div>
      <div class="context-source context-statuses"><span class="status ok">原件已接入</span><span class="status pending">当前 ${cohortLabel()}</span></div>
    </div>
    <div class="policy-note">
      <span class="policy-code">0</span>
      <div><strong>思想品德为校本育人要求</strong><p>保留在培养方案原始数据与追溯记录中，不作为认证毕业要求，不参与指标点及最终达成度计算。</p></div>
      <span class="status neutral">不参与评价</span>
    </div>
    <div class="metric-grid">
      ${metric("毕业要求", stats.requirementCount, "认证毕业要求1-12")}
      ${metric("评价指标点", stats.indicatorCount, `${stats.supportedIndicatorCount} 个均已建立课程支撑`)}
      ${metric("支撑课程", stats.matrixCourseCount, "培养方案原始矩阵课程全部保留")}
      ${metric("培养方案支撑关系", stats.matrixLinkCount, `${stats.selectedEvaluationLinkCount} 条已选作评价关系`)}
    </div>
    <div class="dashboard-grid top-gap">
      <section class="panel span-2">
        <div class="panel-header">
          <div><h2>毕业要求结构</h2><p>已从培养方案第二部分与实现矩阵同步</p></div>
          <button class="text-button" data-page-link="requirements">查看完整内容</button>
        </div>
        <div class="table-wrap compact-table">
          <table>
            <thead><tr><th>编号</th><th>毕业要求</th><th>指标点</th><th>支撑课程</th><th>状态</th></tr></thead>
            <tbody>${requirementRows.join("")}</tbody>
          </table>
        </div>
      </section>
      <section class="panel">
        <div class="panel-header"><div><h2>支撑强度分布</h2><p>矩阵关系数量</p></div></div>
        <div class="panel-body level-summary">
          ${levelBar("H", "强支撑", stats.levelCounts.H, stats.matrixLinkCount)}
          ${levelBar("M", "中支撑", stats.levelCounts.M, stats.matrixLinkCount)}
          ${levelBar("L", "弱支撑", stats.levelCounts.L, stats.matrixLinkCount)}
          <div class="summary-divider"></div>
          <div class="summary-line"><span>课程大纲已匹配课程</span><strong>${stats.syllabusAttachedCourseCount} / ${stats.matrixCourseCount}</strong></div>
          <div class="summary-line"><span>校本/选修原始关系</span><strong>${stats.excludedMatrixLinkCount} 条（不计入）</strong></div>
          <div class="summary-line"><span>2022版适用年级记录</span><strong>${state.data.importSummary.attainmentRecordsInPlanCohorts} 条</strong></div>
          <div class="summary-line"><span>旧年级/未标注记录</span><strong>${state.data.importSummary.attainmentRecordsExcludedByCohort} 条（不计入）</strong></div>
          <div class="summary-line"><span>课程支撑资料索引</span><strong>${state.data.importSummary.evidenceFiles} 份</strong></div>
          <div class="summary-line"><span>毕业要求达成计算</span><span class="status pending">阶段计算</span></div>
        </div>
      </section>
    </div>
    <section class="panel top-gap source-callout">
      <div class="source-mark">✓</div>
      <div><h2>培养方案、评价记录和支撑资料已接入</h2><p>原始矩阵含 ${stats.sourceMatrixCourseCount} 门课程、${stats.sourceMatrixLinkCount} 条关系；除校本0思想品德外，评价口径保留 ${stats.matrixCourseCount} 门矩阵课程、${stats.matrixLinkCount} 条有效关系。已建立 ${state.data.importSummary.evidenceFiles} 份资料索引。</p></div>
      ${fileLink(view.plan.sourcePath, "查看培养方案原件", "primary")}
    </section>`;
}

function teacherWorkspace(role, user) {
  const teacher = currentTeacher();
  const assignments = currentCourseAssignments();
  const courseRows = assignments
    .map((assignment) => {
      const course = courseById(assignment.courseId);
      if (!course) return null;
      const files = state.data.evidence.filter(
        (item) => item.planVersionId === state.selectedPlanId && item.courseId === course.id,
      );
      const template = course.archiveRequired
        ? (state.data.materialTemplates || []).find((item) => item.id === course.archiveTemplateId)
        : null;
      const archiveFiles = course.archiveRequired ? files : [];
      const presentCodes = new Set(archiveFiles.map((item) => String(item.archiveItemCode || "")).filter(Boolean));
      const completed = (template?.items || []).filter((item) => presentCodes.has(String(item.code))).length;
      const expected = template?.items?.length || 0;
      const records = state.data.attainmentRecords.filter(
        (item) =>
          item.planVersionId === state.selectedPlanId &&
          item.courseId === course.id &&
          Number(item.cohortYear) === Number(state.selectedCohortYear),
      );
      return { assignment, course, files, completed, expected, records };
    })
    .filter(Boolean)
    .sort((a, b) => Number(a.course.sequence || 9999) - Number(b.course.sequence || 9999));
  const archiveCourseCount = courseRows.filter((item) => item.course.archiveRequired).length;
  const materialCount = courseRows.reduce(
    (sum, item) => sum + (item.course.archiveRequired ? item.files.length : 0),
    0,
  );
  const completedItems = courseRows.reduce((sum, item) => sum + item.completed, 0);
  const expectedItems = courseRows.reduce((sum, item) => sum + item.expected, 0);
  const coverage = expectedItems ? completedItems / expectedItems : 0;
  return `
    <div class="context-bar role-context">
      <div><span class="context-label">当前教师</span><strong>${escapeHtml(teacher?.name || user?.name || "课程教师")}</strong></div>
      <div><span class="context-label">工号</span><strong>${escapeHtml(teacher?.employeeNo || user?.account || "—")}</strong></div>
      <div><span class="context-label">数据范围</span><strong>本人负责的课程与课程档案</strong></div>
      <div class="context-source"><span class="status ok">${courseRows.length} 门负责课程</span></div>
    </div>
    <div class="metric-grid task-metrics">
      ${metric("负责课程", courseRows.length, "由教师—课程分配关系确定")}
      ${metric("需建档课程", archiveCourseCount, "由专业负责人设置")}
      ${metric("课程档案材料", materialCount, "仅统计需建立档案的课程")}
      ${metric("档案清单覆盖", percentage(coverage), `${completedItems} / ${expectedItems} 个归档项目`)}
    </div>
    <section class="panel top-gap">
      <div class="panel-header"><div><h2>我的课程</h2><p>可查看课程目标达成结果、检查课程档案并上传补充材料</p></div><span class="status ok">${escapeHtml(role.name)}</span></div>
      <div class="table-wrap">
        <table class="teacher-course-table"><thead><tr><th>课程</th><th>课程类别</th><th>开课学期</th><th>分配依据</th><th>档案清单</th><th>${cohortLabel()}评价</th><th>操作</th></tr></thead>
        <tbody>${courseRows.map((item) => `<tr>
          <td><strong>${escapeHtml(item.course.name)}</strong><span class="cell-note">${escapeHtml(item.course.code)}</span></td>
          <td>${escapeHtml(item.course.category || item.course.archiveType || "—")}</td>
          <td>${escapeHtml((item.course.offeredSemesters || []).map((semester) => `第${semester}学期`).join("、") || "—")}</td>
          <td><span class="status ok">${escapeHtml(item.assignment.status)}</span><span class="cell-note">${escapeHtml(item.assignment.sourceType)}</span></td>
          <td>${item.course.archiveRequired ? `<strong>${item.completed}/${item.expected || 10}</strong><span class="cell-note">${item.files.length} 份材料</span>` : '<span class="status neutral">无需建档</span>'}</td>
          <td>${item.records.length ? `<strong>${percentage(average(item.records.map((record) => record.value)))}</strong><span class="cell-note">${item.records.length} 条记录</span>` : '<span class="status neutral">暂无数据</span>'}</td>
          <td><div class="course-action-group"><button class="link-button" data-course-id="${escapeHtml(item.course.id)}">课程详情</button>${item.course.archiveRequired ? `<button class="text-button" data-manage-course="${escapeHtml(item.course.id)}">维护档案</button>` : ""}</div></td>
        </tr>`).join("") || '<tr><td colspan="7" class="empty-cell">尚未分配负责课程，请联系专业负责人配置。</td></tr>'}</tbody></table>
      </div>
    </section>
    <section class="stage-note top-gap"><strong>权限边界</strong><span>课程教师只能查看、评价和维护本人负责的课程；培养方案、毕业要求和课程支撑矩阵为只读，不能越权维护其他教师课程。</span></section>`;
}

function tasks() {
  const role = currentRole();
  const user = currentUser();
  if (role.id === "role-teacher") return teacherWorkspace(role, user);
  const roleTasks = state.data.userTasks.filter((item) => item.roleId === role.id);
  const highPriority = roleTasks.filter((item) => item.priority === "高").length;
  const activeTasks = roleTasks.filter((item) => item.status !== "已完成").length;
  const permissionNames = role.permissions
    .map((permissionId) => state.data.permissionCatalog.find((item) => item.id === permissionId)?.name)
    .filter(Boolean);
  return `
    <div class="context-bar role-context">
      <div><span class="context-label">当前用户</span><strong>${escapeHtml(user?.name || role.name)}</strong></div>
      <div><span class="context-label">角色</span><strong>${escapeHtml(role.name)}</strong></div>
      <div><span class="context-label">数据范围</span><strong>${escapeHtml(role.scope)}</strong></div>
      <div class="context-source"><span class="status ok">${role.permissions.length} 项权限</span></div>
    </div>
    <div class="metric-grid task-metrics">
      ${metric("待办任务", activeTasks, "按当前角色和数据范围过滤")}
      ${metric("高优先级", highPriority, "需要优先处理或审核")}
      ${metric("职责事项", role.tasks.length, "角色岗位职责清单")}
      ${metric("授权权限", role.permissions.length, "最小权限原则配置")}
    </div>
    <div class="task-layout top-gap">
      <section class="panel">
        <div class="panel-header"><div><h2>${escapeHtml(role.name)}任务清单</h2><p>${escapeHtml(role.summary)}</p></div></div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>任务</th><th>业务对象</th><th>期限</th><th>优先级</th><th>状态</th><th>允许操作</th></tr></thead>
            <tbody>${roleTasks
              .map((item) => `<tr><td><strong>${escapeHtml(item.title)}</strong></td><td>${escapeHtml(item.object)}</td><td>${escapeHtml(item.dueDate)}</td><td><span class="priority priority-${item.priority === "高" ? "high" : "medium"}">${escapeHtml(item.priority)}</span></td><td><span class="status ${item.status.includes("进行") ? "ok" : "pending"}">${escapeHtml(item.status)}</span></td><td>${escapeHtml(item.action)}</td></tr>`)
              .join("")}</tbody>
          </table>
        </div>
      </section>
      <section class="panel">
        <div class="panel-header"><div><h2>岗位职责</h2><p>当前角色需要完成的业务责任</p></div></div>
        <ol class="responsibility-list">${role.tasks.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ol>
        <div class="permission-summary">
          <strong>已授权操作</strong>
          <div>${permissionNames.map((name) => `<span>${escapeHtml(name)}</span>`).join("")}</div>
        </div>
      </section>
    </div>`;
}

function majors() {
  return `
    <section class="panel">
      <div class="panel-header"><div><h2>专业认证台账</h2><p>当前共配置 3 个专业，机自为本阶段重点</p></div></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>专业代码</th><th>专业名称</th><th>简称</th><th>认证类型</th><th>培养方案</th><th>数据状态</th><th>建设状态</th></tr></thead>
          <tbody>${state.data.majors
            .map((major) => {
              const plan = state.data.planVersions.find((item) => item.id === major.activePlanVersionId);
              return `<tr class="${major.id === "m-me" ? "focus-row" : ""}">
                <td>${escapeHtml(major.code)}</td>
                <td><strong>${escapeHtml(major.name)}</strong>${major.id === "m-me" ? '<span class="focus-label">重点</span>' : ""}</td>
                <td>${escapeHtml(major.shortName)}</td>
                <td>${escapeHtml(major.accreditationType)}</td>
                <td>${escapeHtml(plan?.name || "-")}</td>
                <td><span class="status ${major.id === "m-me" ? "ok" : "pending"}">${escapeHtml(major.dataStatus)}</span></td>
                <td>${escapeHtml(major.status)}</td>
              </tr>`;
            })
            .join("")}</tbody>
        </table>
      </div>
    </section>`;
}

function plans() {
  const plan = currentPlan();
  const sortedPlans = [...state.data.planVersions].sort((a, b) => {
    if (a.majorId === "m-me" && b.majorId !== "m-me") return -1;
    if (a.majorId !== "m-me" && b.majorId === "m-me") return 1;
    return String(a.versionNo).localeCompare(String(b.versionNo), "zh-CN", { numeric: true });
  });
  return `
    <section class="panel">
      <div class="panel-header"><div><h2>培养方案版本</h2><p>版本数据独立保存，后续修订不会覆盖历史方案</p></div></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>专业</th><th>方案版本</th><th>版本号</th><th>继承版本</th><th>适用年级</th><th>总学分</th><th>生命周期</th><th>状态</th><th>原件</th></tr></thead>
          <tbody>${sortedPlans
            .map((item) => {
              const major = state.data.majors.find((row) => row.id === item.majorId);
              const parent = state.data.planVersions.find((row) => row.id === item.parentPlanVersionId);
              return `<tr>
                <td>${escapeHtml(major?.name)}</td><td><strong>${escapeHtml(item.name)}</strong></td><td>${escapeHtml(item.versionNo)}</td>
                <td>${escapeHtml(parent?.name || "—")}</td><td>${item.gradeStart}-${item.gradeEnd}</td><td>${item.credits ?? "-"}</td><td>${escapeHtml(item.lifecycle)}</td>
                <td><span class="status ${item.id === "p2022" ? "ok" : "pending"}">${escapeHtml(item.status)}</span></td>
                <td>${item.sourcePath ? fileLink(item.sourcePath, "打开", "link-button") : '<span class="muted">待导入</span>'}</td>
              </tr>`;
            })
            .join("")}</tbody>
        </table>
      </div>
    </section>
    ${plan.id === "p2022" ? planProfile() : ""}`;
}

function planProfile() {
  const view = state.data.planView;
  return `
    <div class="profile-grid top-gap">
      <section class="panel"><div class="panel-header"><h2>方案规模</h2></div><div class="panel-body key-values">
        <div><span>毕业要求</span><strong>${view.stats.requirementCount}</strong></div>
        <div><span>指标点</span><strong>${view.stats.indicatorCount}</strong></div>
        <div><span>支撑课程</span><strong>${view.stats.matrixCourseCount}</strong></div>
        <div><span>课程目录记录</span><strong>${state.data.courseCatalog.length}</strong></div>
      </div></section>
      <section class="panel"><div class="panel-header"><h2>版本规则</h2></div><div class="panel-body prose">
        <p>培养方案与 2022-2025 级学生绑定；认证达成评价采用毕业要求1-12及其34个指标点。</p>
        <p>校本0思想品德保留在培养方案版本中，但不进入指标点和毕业要求达成度计算。</p>
        <p>2026版已建立独立草稿入口。后续修订从旧版复制产生新版本，课程、毕业要求、矩阵、评价资料和结果均绑定版本，历史版本保持只读和可追溯。</p>
      </div></section>
    </div>`;
}

function requirements() {
  const view = state.data.planView;
  if (!view.requirements.length) return emptyPlanState();
  return `
    <section class="policy-note policy-note-page">
      <span class="policy-code">0</span>
      <div><strong>${escapeHtml(view.schoolRequirements[0]?.name || "思想品德")}</strong><p>${escapeHtml(view.schoolRequirements[0]?.desc || "校本育人要求")}</p></div>
      <span class="status neutral">保留但不评价</span>
    </section>
    <section class="panel">
      <div class="panel-header"><div><h2>认证毕业要求与指标点</h2><p>${view.requirements.length} 项毕业要求，${view.indicators.length} 个可评价指标点；编号从1至12</p></div><span class="status ok">参与达成评价</span></div>
      <div class="requirement-list">
        ${view.requirements
          .map((requirement, index) => {
            const indicators = view.indicators.filter((item) => item.requirementId === requirement.id);
            return `<details class="requirement-item" ${index < 2 ? "open" : ""}>
              <summary>
                <span class="requirement-code">${escapeHtml(requirement.code)}</span>
                <span><button class="requirement-drill-link" data-drill-requirement="${requirement.id}">${escapeHtml(requirement.name)}</button><small>${indicators.length} 个指标点 · 单击名称查看支撑课程</small></span>
                <span class="status ok">已导入</span>
              </summary>
              <div class="requirement-content">
                <p>${escapeHtml(requirement.desc)}</p>
                <div class="indicator-list">${indicators
                  .map((indicator) => `<button class="indicator-drill" data-drill-indicator="${indicator.id}"><span>${escapeHtml(indicator.code)}</span><p>${escapeHtml(indicator.desc)}</p><em>阈值 ${Math.round(indicator.threshold * 100)}% · 查看课程</em></button>`)
                  .join("")}</div>
              </div>
            </details>`;
          })
          .join("")}
      </div>
    </section>
    ${requirementSupportDrilldown()}`;
}

function requirementSupportDrilldown() {
  const view = state.data.planView;
  let requirement = view.requirements.find((item) => item.id === state.drillRequirementId) || view.requirements[0];
  let indicator = view.indicators.find((item) => item.id === state.drillIndicatorId);
  if (indicator && indicator.requirementId !== requirement.id) {
    requirement = view.requirements.find((item) => item.id === indicator.requirementId) || requirement;
    state.drillRequirementId = requirement.id;
  }
  const requirementIndicators = view.indicators.filter((item) => item.requirementId === requirement.id);
  const targetIndicatorIds = new Set(
    indicator ? [indicator.id] : requirementIndicators.map((item) => item.id),
  );
  const links = view.links.filter((item) => targetIndicatorIds.has(item.indicatorId));
  const rows = [...new Set(links.map((item) => item.courseId))]
    .map((courseId) => {
      const course = courseById(courseId);
      const courseLinks = links.filter((item) => item.courseId === courseId);
      const evaluationLinks = (view.evaluationLinks || []).filter(
        (item) =>
          item.courseId === courseId &&
          targetIndicatorIds.has(item.indicatorId) &&
          item.evaluationSelected,
      );
      const evaluationIndicatorIds = new Set(evaluationLinks.map((item) => item.indicatorId));
      const objectiveIds = new Set(
        state.data.objectiveMappings
          .filter((item) => targetIndicatorIds.has(item.indicatorId))
          .map((item) => item.objectiveId),
      );
      const objectiveCount = state.data.objectives.filter(
        (item) => item.courseId === courseId && (!indicator || objectiveIds.has(item.id)),
      ).length;
      const files = state.data.evidence.filter((item) => item.planVersionId === state.selectedPlanId && item.courseId === courseId);
      const records = state.data.attainmentRecords.filter(
        (item) =>
          item.planVersionId === state.selectedPlanId &&
          item.courseId === courseId &&
          targetIndicatorIds.has(item.indicatorId) &&
          Number(item.cohortYear) === Number(state.selectedCohortYear),
      );
      const evaluationRecords = records.filter((item) => evaluationIndicatorIds.has(item.indicatorId));
      return {
        course,
        courseLinks,
        evaluationLinks,
        objectiveCount,
        syllabusCount: files.filter((item) => item.materialType === "课程大纲").length,
        materialCount: files.length,
        recordCount: evaluationRecords.length,
        value: average(evaluationRecords.map((item) => item.value)),
      };
    })
    .filter((item) => item.course)
    .sort((a, b) => a.course.name.localeCompare(b.course.name, "zh-CN"));
  return `
    <section id="requirementSupport" class="panel top-gap drill-panel">
      <div class="panel-header">
        <div><h2>${escapeHtml(requirement.code)} ${escapeHtml(requirement.name)}${indicator ? ` · 指标点${escapeHtml(indicator.code)}` : ""}</h2><p>支撑课程来自培养方案；评价标识和权重来自专业负责人配置，结果只显示${cohortLabel()}</p></div>
        <div class="drill-indicator-filter">
          <button data-drill-requirement="${requirement.id}" class="${indicator ? "" : "active"}">全部指标点</button>
          ${requirementIndicators.map((item) => `<button data-drill-indicator="${item.id}" class="${indicator?.id === item.id ? "active" : ""}">${escapeHtml(item.code)}</button>`).join("")}
        </div>
      </div>
      ${indicator ? `<div class="stage-note"><strong>指标点${escapeHtml(indicator.code)}</strong><span>${escapeHtml(indicator.desc)}</span></div>` : ""}
      <div class="table-wrap"><table><thead><tr><th>支撑课程</th><th>支撑指标点</th><th>评价用途</th><th>课程目标</th><th>课程大纲</th><th>支撑材料</th><th>${cohortLabel()}评价</th><th>课程详情</th></tr></thead>
      <tbody>${rows.map((item) => `<tr>
        <td><button class="course-drill-link" data-course-id="${item.course.id}">${escapeHtml(item.course.name)}</button><span class="cell-note">${escapeHtml(item.course.code)}</span></td>
        <td>${item.courseLinks.map((link) => `${escapeHtml(link.indicatorCode)}(${escapeHtml(link.level)})`).join("、")}</td>
        <td>${item.evaluationLinks.length ? item.evaluationLinks.map((link) => `<span class="evaluation-use-tag">${escapeHtml(link.indicatorCode)} · ${percentage(link.evaluationWeight)}</span>`).join(" ") : '<span class="status neutral">不参与汇总</span>'}</td>
        <td>${item.objectiveCount || '<span class="muted">待映射</span>'}</td>
        <td>${item.syllabusCount}</td><td>${item.materialCount}</td>
        <td>${item.recordCount ? `<strong>${percentage(item.value)}</strong><span class="cell-note">${item.recordCount}条记录</span>` : '<span class="status neutral">暂无本年级数据</span>'}</td>
        <td><button class="link-button" data-course-id="${item.course.id}">查看</button></td>
      </tr>`).join("") || '<tr><td colspan="8" class="empty-cell">该范围尚未配置支撑课程</td></tr>'}</tbody></table></div>
    </section>`;
}

function courseDetail() {
  const view = state.data.planView;
  const course = courseById(state.selectedCourseId);
  if (!course) return `<section class="empty-state"><h2>未选择课程</h2><p>请从毕业要求或指标点的支撑课程列表进入课程详情。</p><button id="backToRequirements" class="primary">返回毕业要求</button></section>`;
  if (!canManageCourse(course.id)) {
    return `<section class="empty-state"><div class="empty-symbol">!</div><h2>该课程不在本人负责范围</h2><p>课程教师只能查看和维护教师—课程分配表中属于本人的课程。</p><button class="primary" data-page-link="tasks">返回我的课程</button></section>`;
  }
  const contextRequirement = view.requirements.find((item) => item.id === state.drillRequirementId);
  const contextIndicator = view.indicators.find((item) => item.id === state.drillIndicatorId);
  const supportLinks = view.links.filter((item) => item.courseId === course.id);
  const evaluationLinks = (view.evaluationLinks || []).filter(
    (item) => item.courseId === course.id && item.evaluationSelected,
  );
  const evaluationLinkByIndicator = new Map(
    evaluationLinks.map((item) => [item.indicatorId, item]),
  );
  const syllabi = state.data.syllabi.filter((item) => item.courseId === course.id);
  const objectives = state.data.objectives.filter((item) => item.courseId === course.id);
  const mappingsByObjective = new Map();
  state.data.objectiveMappings.forEach((mapping) => {
    if (!mappingsByObjective.has(mapping.objectiveId)) mappingsByObjective.set(mapping.objectiveId, []);
    mappingsByObjective.get(mapping.objectiveId).push(mapping);
  });
  const assessmentsByObjective = new Map();
  state.data.assessmentItems.forEach((item) => {
    if (!assessmentsByObjective.has(item.objectiveId)) assessmentsByObjective.set(item.objectiveId, []);
    assessmentsByObjective.get(item.objectiveId).push(item);
  });
  const records = state.data.attainmentRecords.filter(
    (item) =>
      item.planVersionId === state.selectedPlanId &&
      item.courseId === course.id &&
      Number(item.cohortYear) === Number(state.selectedCohortYear),
  );
  const files = state.data.evidence.filter(
    (item) =>
      item.planVersionId === state.selectedPlanId &&
      item.courseId === course.id &&
      (!(item.cohortYears || []).length || (item.cohortYears || []).map(Number).includes(Number(state.selectedCohortYear))),
  );
  const objectiveRows = objectives.slice(0, 40).map((objective) => {
    const mappings = mappingsByObjective.get(objective.id) || [];
    const assessments = assessmentsByObjective.get(objective.id) || [];
    const syllabus = syllabi.find((item) => item.id === objective.syllabusId);
    const relevant = !contextIndicator || mappings.some((item) => item.indicatorId === contextIndicator.id);
    return `<article class="objective-card ${relevant ? "is-relevant" : ""}">
      <div class="objective-head"><span>${escapeHtml(objective.code)}</span><strong>${escapeHtml(syllabus?.fileName || objective.source)}</strong><em>权重 ${percentage(objective.weight)}</em></div>
      <p>${escapeHtml(objective.desc)}</p>
      <div class="objective-meta"><span>支撑指标点：${escapeHtml(mappings.map((item) => item.indicatorCode).join("、") || "待映射")}</span><span>考核项：${escapeHtml(assessments.map((item) => item.name).join("、") || "待补充")}</span></div>
    </article>`;
  });
  return `
    <div class="detail-actions"><button id="backToRequirements" class="secondary-button">返回毕业要求与指标点</button>${course.archiveRequired ? '<button id="openAllCourseMaterials" class="primary">维护本课程档案</button>' : ""}</div>
    <div class="context-bar top-gap">
      <div><span class="context-label">课程</span><strong>${escapeHtml(course.name)}</strong></div>
      <div><span class="context-label">培养方案</span><strong>${escapeHtml(view.plan.name)}</strong></div>
      <div><span class="context-label">评价年级</span><strong>${cohortLabel()}</strong></div>
      <div class="context-source context-statuses"><span class="status ${course.archiveRequired ? "ok" : "neutral"}">${course.archiveRequired ? escapeHtml(course.archiveType || "课程档案") : "无需建档"}</span><span class="status pending">${escapeHtml(contextIndicator ? `指标点${contextIndicator.code}` : contextRequirement ? `毕业要求${contextRequirement.code}` : "全部支撑")}</span></div>
    </div>
    <div class="metric-grid">
      ${metric("支撑 / 评价指标点", `${supportLinks.length} / ${evaluationLinks.length}`, evaluationLinks.length ? `参与评价：${evaluationLinks.map((item) => `${item.indicatorCode}(${percentage(item.evaluationWeight)})`).join("、")}` : "本课程暂未用于指标点评价")}
      ${metric("课程目标", objectives.length, `${syllabi.length} 份大纲已结构化解析`)}
      ${metric(`${cohortLabel()}评价记录`, records.length, `阶段均值 ${percentage(average(records.map((item) => item.value)))}`)}
      ${metric("可查支撑材料", files.length, "共享资料与本年级资料")}
    </div>
    ${archiveTemplateSection(course, files)}
    <section class="panel top-gap">
      <div class="panel-header"><div><h2>课程目标与指标点映射</h2><p>${contextIndicator ? `与指标点${escapeHtml(contextIndicator.code)}直接关联的课程目标已突出显示` : "展示各版课程大纲中可解析的课程目标和考核项"}</p></div></div>
      <div class="objective-list">${objectiveRows.join("") || '<div class="empty-cell">该课程大纲尚未提取到结构化课程目标，可在下方打开原始大纲查看。</div>'}</div>
    </section>
    <div class="detail-grid top-gap">
      <section class="panel"><div class="panel-header"><div><h2>课程大纲</h2><p>工作目录内已归档的大纲文件</p></div></div><div class="table-wrap"><table><thead><tr><th>文件</th><th>课程目标</th><th>来源</th></tr></thead><tbody>
        ${files.filter((item) => item.materialType === "课程大纲").map((item) => `<tr><td>${escapeHtml(item.name)}</td><td>${syllabi.find((row) => row.path === item.path)?.objectiveCount ?? "—"}</td><td>${evidenceLink(item)}</td></tr>`).join("") || '<tr><td colspan="3" class="empty-cell">暂无课程大纲</td></tr>'}
      </tbody></table></div></section>
      <section class="panel"><div class="panel-header"><div><h2>${cohortLabel()}评价结果</h2><p>其他年级结果不进入本表；仅标记“参与汇总”的记录进入毕业要求计算</p></div></div><div class="table-wrap"><table><thead><tr><th>指标点</th><th>达成值</th><th>评价用途</th><th>质量</th><th>评价表</th></tr></thead><tbody>
        ${records.map((item) => {
          const evaluationLink = evaluationLinkByIndicator.get(item.indicatorId);
          return `<tr><td><strong>${escapeHtml(item.indicatorCode)}</strong></td><td>${percentage(item.value)}</td><td>${evaluationLink ? `<span class="status ok">参与汇总 · ${percentage(evaluationLink.evaluationWeight)}</span>` : '<span class="status neutral">不参与汇总</span>'}</td><td><span class="status ${item.qualityFlag === "一致" ? "ok" : "pending"}">${escapeHtml(item.qualityFlag || "已解析")}</span></td><td>${fileLink(item.sourcePath, "查看", "link-button")}</td></tr>`;
        }).join("") || '<tr><td colspan="5" class="empty-cell">该年级暂无结构化评价结果</td></tr>'}
      </tbody></table></div></section>
    </div>
    <section class="panel top-gap"><div class="panel-header"><div><h2>支撑材料</h2><p>当前先展示50份，共 ${files.length} 份；可进入课程资料库查看全部</p></div></div><div class="table-wrap"><table><thead><tr><th>资料类别</th><th>文件</th><th>关联指标点</th><th>大小</th><th>查看</th></tr></thead><tbody>
      ${files.slice(0, 50).map((item) => `<tr><td><span class="material-type">${escapeHtml(item.materialType)}</span></td><td class="file-name-cell">${evidenceNameCell(item)}</td><td>${escapeHtml((item.indicatorCodes || []).join("、") || "—")}</td><td>${evidenceSizeLabel(item)}</td><td>${evidenceLink(item)}</td></tr>`).join("") || '<tr><td colspan="5" class="empty-cell">暂无支撑材料</td></tr>'}
    </tbody></table></div></section>`;
}

function numericPlanValue(value) {
  const match = String(value ?? "").replaceAll(",", ".").match(/-?\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : 0;
}

function formatPlanNumber(value) {
  const number = Number(value || 0);
  return Number.isInteger(number) ? String(number) : number.toFixed(1).replace(/\.0$/, "");
}

function courseLoadLabel(course) {
  return course.hours ? `${escapeHtml(course.hours)} ${escapeHtml(course.durationUnit || "学时")}` : "—";
}

function teachingAllocationLabel(course) {
  const labels = [
    ["讲授", course.teachingAllocation?.lecture],
    ["实验", course.teachingAllocation?.experiment],
    ["上机", course.teachingAllocation?.computer],
    ["实践", course.teachingAllocation?.practice],
  ]
    .filter(([, value]) => String(value || "").trim())
    .map(([label, value]) => `${label} ${value}`);
  return labels.length ? labels.join(" / ") : "—";
}

function offeredSemesterLabel(course) {
  const semesters = course.offeredSemesters || [];
  return semesters.length ? semesters.map((item) => `第${item}学期`).join("、") : "—";
}

function curriculum() {
  const view = state.data.planView;
  if (!view.requirements.length) return emptyPlanState();
  const catalog = state.data.courseCatalog.filter(
    (item) => !item.planVersionId || item.planVersionId === state.selectedPlanId,
  );
  const requiredCourses = catalog.filter((item) => item.requirementType !== "选修课");
  const electiveCourses = catalog.filter((item) => item.requirementType === "选修课");
  const query = state.courseFilter.trim().toLowerCase();
  const rows = catalog
    .filter(
      (item) =>
        state.curriculumRequirementType === "all" ||
        item.requirementType === state.curriculumRequirementType,
    )
    .filter((item) =>
      `${item.code}${item.name}${item.category}${item.nature}${item.assessmentMethod || ""}`
        .toLowerCase()
        .includes(query),
    );
  const matrixByName = new Map(view.courses.map((item) => [normalizeNameClient(item.name), item]));
  const matrixByCode = new Map();
  view.courses.forEach((course) => {
    String(course.code || "")
      .split("/")
      .filter(Boolean)
      .forEach((code) => matrixByCode.set(code, course));
  });
  const plan = currentPlan();
  const creditSummary = plan?.creditSummary || {};
  const graduationCredits = numericPlanValue(creditSummary.totalCredits ?? plan?.credits);
  const requiredCredits =
    creditSummary.requiredCredits !== undefined
      ? numericPlanValue(creditSummary.requiredCredits)
      : requiredCourses.reduce((sum, item) => sum + numericPlanValue(item.credits), 0);
  const minimumElectiveCredits =
    creditSummary.minimumElectiveCredits !== undefined
      ? numericPlanValue(creditSummary.minimumElectiveCredits)
      : Math.max(0, graduationCredits - requiredCredits);
  const totalHours = catalog
    .filter((item) => item.durationUnit !== "周")
    .reduce((sum, item) => sum + numericPlanValue(item.hours), 0);
  const totalWeeks = catalog
    .filter((item) => item.durationUnit === "周")
    .reduce((sum, item) => sum + numericPlanValue(item.hours), 0);
  const semesterStats = Array.from({ length: 8 }, (_, index) => {
    const semester = index + 1;
    const semesterCourses = catalog.filter((course) =>
      (course.semesterLoads || []).some((item) => Number(item.semester) === semester),
    );
    const loads = semesterCourses.flatMap((course) =>
      (course.semesterLoads || []).filter((item) => Number(item.semester) === semester),
    );
    return {
      semester,
      courseCount: semesterCourses.length,
      hours: loads.filter((item) => item.unit !== "周").reduce((sum, item) => sum + numericPlanValue(item.value), 0),
      weeks: loads.filter((item) => item.unit === "周").reduce((sum, item) => sum + numericPlanValue(item.value), 0),
    };
  });
  const creditStructurePanel = (creditSummary.categories || []).length
    ? `<section class="panel top-gap">
        <div class="panel-header"><div><h2>毕业学分结构</h2><p>数据直接取自${escapeHtml(creditSummary.source || "培养方案学分结构表")}，备选课程不重复计入毕业总学分</p></div><span class="status ok">合计 ${formatPlanNumber(graduationCredits)} 学分</span></div>
        <div class="table-wrap">
          <table class="credit-structure-table">
            <thead><tr><th>课程类别</th><th>理论必修</th><th>理论选修</th><th>实践必修</th><th>实践选修</th><th>小计</th><th>比例</th></tr></thead>
            <tbody>
              ${(creditSummary.categories || [])
                .map(
                  (item) => `<tr><td><strong>${escapeHtml(item.name)}</strong></td><td>${formatPlanNumber(item.theoryRequired)}</td><td>${formatPlanNumber(item.theoryElective)}</td><td>${formatPlanNumber(item.practiceRequired)}</td><td>${formatPlanNumber(item.practiceElective)}</td><td><strong>${formatPlanNumber(item.subtotal)}</strong></td><td>${escapeHtml(item.ratio || "—")}</td></tr>`,
                )
                .join("")}
              <tr class="summary-row"><td><strong>学分合计</strong></td><td><strong>${formatPlanNumber(creditSummary.theoryRequiredCredits)}</strong></td><td><strong>${formatPlanNumber(creditSummary.theoryElectiveCredits)}</strong></td><td><strong>${formatPlanNumber(creditSummary.practiceRequiredCredits)}</strong></td><td><strong>${formatPlanNumber(creditSummary.practiceElectiveCredits)}</strong></td><td><strong>${formatPlanNumber(graduationCredits)}</strong></td><td><strong>100%</strong></td></tr>
            </tbody>
          </table>
        </div>
      </section>`
    : "";
  return `
    <div class="metric-grid curriculum-metrics">
      ${metric("毕业总学分", formatPlanNumber(graduationCredits), "2025修订计算表规定的最低毕业学分")}
      ${metric("必修学分", formatPlanNumber(requiredCredits), `${requiredCourses.length} 个必修课程条目 · 可纳入支撑与评价`)}
      ${metric("选修最低学分", formatPlanNumber(minimumElectiveCredits), `${electiveCourses.length} 个选修及备选课程条目`)}
      ${metric("课程条目", catalog.length, `${formatPlanNumber(totalHours)} 学时 · ${formatPlanNumber(totalWeeks)} 周集中实践`)}
    </div>
    <div class="stage-note curriculum-policy top-gap"><strong>学分统计口径</strong><span>毕业总学分按2025修订计算表统计为 ${formatPlanNumber(graduationCredits)} 学分，其中必修 ${formatPlanNumber(requiredCredits)} 学分、选修最低 ${formatPlanNumber(minimumElectiveCredits)} 学分。课程目录保留全部备选项，但不把“2选1”和同组选修课程重复计入毕业总学分。</span></div>
    ${creditSummary.legacyWordTotalCredits ? `<div class="stage-note curriculum-policy top-gap"><strong>版本差异</strong><span>Word培养方案旧学分表为 ${formatPlanNumber(creditSummary.legacyWordTotalCredits)} 学分；2025修订计算表为 ${formatPlanNumber(graduationCredits)} 学分，调整 ${formatPlanNumber(creditSummary.revisionDifference)} 学分。系统以修订计算表为准。</span></div>` : ""}
    <div class="stage-note curriculum-policy top-gap"><strong>课程分类口径</strong><span>课程性质、学分、学时和开课学期均按培养方案展示。凡在培养方案原始支撑矩阵中具有 H/M/L 支撑关系的课程，无论必修、限选、二选一或其他选修性质，均保留在矩阵并进入指标点评价课程候选。</span></div>
    ${creditStructurePanel}
    <section class="panel top-gap">
      <div class="panel-header"><div><h2>开课学期分布</h2><p>按培养方案第1至第8学期教学安排统计课程数及学时/周数</p></div></div>
      <div class="semester-grid">${semesterStats
        .map((item) => `<div class="semester-item"><span>第${item.semester}学期</span><strong>${item.courseCount} 门</strong><small>${formatPlanNumber(item.hours)} 学时${item.weeks ? ` · ${formatPlanNumber(item.weeks)} 周` : ""}</small></div>`)
        .join("")}</div>
    </section>
    <section class="panel top-gap curriculum-panel">
      <div class="panel-header curriculum-toolbar">
        <div><h2>培养方案课程明细</h2><p>当前显示 ${rows.length} 门，共 ${catalog.length} 门课程</p></div>
        <div class="filter-row">
          <select id="curriculumRequirementFilter" title="筛选课程性质">
            <option value="all">全部课程性质</option>
            <option value="必修课" ${state.curriculumRequirementType === "必修课" ? "selected" : ""}>必修课</option>
            <option value="选修课" ${state.curriculumRequirementType === "选修课" ? "selected" : ""}>选修课</option>
          </select>
          <div class="search-box"><input id="courseFilter" value="${escapeHtml(state.courseFilter)}" placeholder="搜索课程代码、名称或类别" /></div>
        </div>
      </div>
      <div class="table-wrap">
        <table class="curriculum-table">
          <thead><tr><th>课程代码</th><th>课程名称</th><th>课程性质</th><th>课程类别</th><th>学分</th><th>总学时/周数</th><th>教学分配</th><th>开课学期</th><th>考核/周次</th><th>评价状态</th></tr></thead>
          <tbody>${rows
            .map((item) => {
              const matrixCourse = matrixByCode.get(item.code) || matrixByName.get(normalizeNameClient(item.name));
              const isElective = item.requirementType === "选修课";
              const natureLabel = item.selectionType || item.requirementType;
              const status = isElective
                ? '<span class="status neutral">不参与评价</span>'
                : matrixCourse
                  ? '<span class="status ok">参与支撑</span>'
                  : '<span class="status pending">未配置支撑</span>';
              const courseName = matrixCourse
                ? `<button class="course-drill-link" data-course-id="${escapeHtml(matrixCourse.id)}">${escapeHtml(item.name)}</button>`
                : `<strong>${escapeHtml(item.name)}</strong>`;
              return `<tr class="${isElective ? "elective-row" : "required-row"}">
                <td class="code-cell">${escapeHtml(item.code)}</td>
                <td>${courseName}${item.remarks ? `<span class="cell-note">${escapeHtml(item.remarks)}</span>` : ""}</td>
                <td><span class="course-nature ${isElective ? "elective" : "required"}">${escapeHtml(natureLabel)}</span><small class="course-nature-source">原表：${escapeHtml(item.nature || "—")}${item.selectionRule ? ` · ${escapeHtml(item.selectionRule)}` : ""}</small></td>
                <td>${escapeHtml(item.category || "—")}</td>
                <td><strong>${escapeHtml(item.credits || "—")}</strong></td>
                <td>${courseLoadLabel(item)}</td>
                <td><span class="course-allocation">${escapeHtml(teachingAllocationLabel(item))}</span></td>
                <td>${escapeHtml(offeredSemesterLabel(item))}</td>
                <td>${escapeHtml(item.assessmentMethod || "—")}</td>
                <td>${status}</td>
              </tr>`;
            })
            .join("") || '<tr><td colspan="10" class="empty-cell">没有符合条件的课程</td></tr>'}</tbody>
        </table>
      </div>
    </section>`;
}

function normalizeNameClient(value) {
  return String(value || "")
    .replaceAll(" ", "")
    .replaceAll("*", "")
    .replaceAll("（", "(")
    .replaceAll("）", ")")
    .replace(/\([^)]*\)/g, "")
    .replace(/[()/_—,-]/g, "");
}

function matrix() {
  const view = state.data.planView;
  if (!view.requirements.length) return emptyPlanState();
  const selectedIndicators =
    state.matrixRequirementId === "all"
      ? view.indicators
      : view.indicators.filter((item) => item.requirementId === state.matrixRequirementId);
  const query = state.matrixFilter.toLowerCase();
  const rows = view.matrixRows.filter((course) => `${course.code}${course.name}`.toLowerCase().includes(query));
  const linkMap = new Map(view.links.map((item) => [`${item.courseId}:${item.indicatorId}`, item]));
  return `
    <div class="matrix-scope-note"><strong>培养方案原始口径</strong><span>本页完整保留培养方案矩阵中全部课程对毕业要求1-12下34个指标点的 H/M/L 支撑关系，不按必修或选修性质排除。实际进入达成计算的课程及权重在“指标点评价配置”中设置。</span></div>
    <section class="panel matrix-panel">
      <div class="panel-header matrix-toolbar">
        <div><h2>课程—指标点支撑矩阵</h2><p>${rows.length} 门课程，当前展示 ${selectedIndicators.length} 个指标点</p></div>
        <div class="matrix-controls">
          <select id="matrixRequirementFilter" title="筛选毕业要求">
            <option value="all">全部毕业要求</option>
            ${view.requirements.map((item) => `<option value="${item.id}" ${item.id === state.matrixRequirementId ? "selected" : ""}>${escapeHtml(item.code)} ${escapeHtml(item.name)}</option>`).join("")}
          </select>
          <div class="search-box"><span>⌕</span><input id="matrixFilter" value="${escapeHtml(state.matrixFilter)}" placeholder="搜索课程" /></div>
        </div>
      </div>
      <div class="matrix-scroll">
        <table class="matrix-table">
          <thead><tr>
            <th class="sticky-col col-seq">序号</th><th class="sticky-col col-course">课程名称</th>
            ${selectedIndicators.map((indicator) => `<th title="${escapeHtml(indicator.desc)}">${escapeHtml(indicator.code)}</th>`).join("")}
            <th>合计</th>
          </tr></thead>
          <tbody>${rows
            .map((course) => {
              let count = 0;
              const cells = selectedIndicators.map((indicator) => {
                const link = linkMap.get(`${course.id}:${indicator.id}`);
                if (link) count += 1;
                return link ? `<td class="level level-${link.level.toLowerCase()}" title="${escapeHtml(course.name)} → ${escapeHtml(indicator.code)}：${link.level} 支撑">${link.level}</td>` : '<td class="matrix-empty">·</td>';
              });
              const selectionNote = course.selectionType === "二选一" && course.selectionOptions?.length
                ? `<small class="cell-note">二选一：${course.selectionOptions.map(escapeHtml).join(" / ")}</small>`
                : course.selectionType === "限选"
                  ? '<small class="cell-note">限选课 · 参与毕业要求评价</small>'
                  : "";
              return `<tr><td class="sticky-col col-seq">${course.sequence}</td><td class="sticky-col col-course"><strong>${escapeHtml(course.name)}</strong><small>${escapeHtml(course.code)}</small>${selectionNote}</td>${cells.join("")}<td class="matrix-total">${count}</td></tr>`;
            })
            .join("")}</tbody>
        </table>
      </div>
      <div class="matrix-footer">
        <div class="legend"><span><i class="legend-h">H</i>强支撑</span><span><i class="legend-m">M</i>中支撑</span><span><i class="legend-l">L</i>弱支撑</span><span><i class="legend-none">·</i>不支撑</span></div>
        ${can("report.export") ? `<a class="secondary-button" href="/api/matrix.csv?planVersionId=${encodeURIComponent(state.selectedPlanId)}">导出支撑矩阵 CSV</a>` : '<span class="status neutral">当前角色仅可查看</span>'}
      </div>
    </section>`;
}

function evaluationConfiguration() {
  const view = state.data.planView;
  if (!view.requirements.length) return emptyPlanState();
  let requirement = view.requirements.find((item) => item.id === state.evaluationRequirementId) || view.requirements[0];
  state.evaluationRequirementId = requirement.id;
  const indicators = view.indicators.filter((item) => item.requirementId === requirement.id);
  let indicator = indicators.find((item) => item.id === state.evaluationIndicatorId) || indicators[0];
  if (!indicator) return emptyPlanState();
  state.evaluationIndicatorId = indicator.id;
  const courseByIdMap = new Map(view.courses.map((item) => [item.id, item]));
  const recordsByCourse = new Map();
  state.data.attainmentRecords
    .filter(
      (item) =>
        item.planVersionId === state.selectedPlanId &&
        item.indicatorId === indicator.id &&
        Number(item.cohortYear) === Number(state.selectedCohortYear),
    )
    .forEach((record) => {
      if (!recordsByCourse.has(record.courseId)) recordsByCourse.set(record.courseId, []);
      recordsByCourse.get(record.courseId).push(record);
    });
  const candidates = (view.evaluationLinks || [])
    .filter((item) => item.indicatorId === indicator.id)
    .map((item) => ({ ...item, course: courseByIdMap.get(item.courseId), records: recordsByCourse.get(item.courseId) || [] }))
    .filter((item) => item.course)
    .sort((a, b) => Number(a.course.sequence || 9999) - Number(b.course.sequence || 9999));
  const selected = candidates.filter((item) => item.evaluationSelected);
  const weightTotal = selected.reduce((sum, item) => sum + Number(item.evaluationWeight || 0), 0);
  const selectedWithData = selected.filter((item) => item.records.length);
  const canEdit = can("evaluation.configure");
  const totalClass = selected.length && Math.abs(weightTotal - 1) <= 0.001 ? "ok" : selected.length ? "bad" : "neutral";
  return `
    <div class="metric-grid">
      ${metric("当前指标点", indicator.code, requirement.name)}
      ${metric("支撑候选课程", candidates.length, "来自培养方案原始支撑矩阵")}
      ${metric("已选评价课程", selected.length, `${selectedWithData.length} 门已有${cohortLabel()}数据`)}
      ${metric("评价权重合计", percentage(weightTotal), "保存时必须等于100%")}
    </div>
    <section class="stage-note top-gap"><strong>两类矩阵相互独立</strong><span>培养方案支撑矩阵保持原始 H/M/L 关系不变。本页只决定哪些支撑课程进入指标点达成计算，以及各课程在该指标点中的评价权重；配置随培养方案版本保存，各年级分别取本年级课程评价结果。</span></section>
    <section class="panel top-gap evaluation-config-panel">
      <div class="panel-header evaluation-config-toolbar">
        <div><h2>指标点评价课程与权重</h2><p>${escapeHtml(view.plan.name)} · 适用${view.plan.gradeStart}-${view.plan.gradeEnd}级</p></div>
        <div class="evaluation-config-selectors">
          <select id="evaluationRequirementFilter" title="选择毕业要求">
            ${view.requirements.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === requirement.id ? "selected" : ""}>${escapeHtml(item.code)} ${escapeHtml(item.name)}</option>`).join("")}
          </select>
          <select id="evaluationIndicatorFilter" title="选择指标点">
            ${indicators.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === indicator.id ? "selected" : ""}>${escapeHtml(item.code)} ${escapeHtml(item.desc)}</option>`).join("")}
          </select>
        </div>
      </div>
      ${state.evaluationConfigurationStatus ? `<p class="configuration-status">${escapeHtml(state.evaluationConfigurationStatus)}</p>` : ""}
      <div class="evaluation-config-summary">
        <div><strong>指标点${escapeHtml(indicator.code)}</strong><span>${escapeHtml(indicator.desc)}</span></div>
        <span id="evaluationWeightTotal" class="status ${totalClass}">权重合计 ${percentage(weightTotal)}</span>
      </div>
      <div class="table-wrap">
        <table class="evaluation-config-table">
          <thead><tr><th>支撑课程</th><th>课程类别</th><th>培养方案支撑</th><th>${cohortLabel()}评价数据</th><th>参与指标点评价</th><th>评价权重</th><th>配置来源</th></tr></thead>
          <tbody>${candidates.map((item) => {
            const courseValue = average(item.records.map((record) => record.value));
            const weightPercent = Number(item.evaluationWeight || 0) * 100;
            return `<tr data-evaluation-candidate="${escapeHtml(item.courseId)}">
              <td><strong>${escapeHtml(item.course.name)}</strong><span class="cell-note">${escapeHtml(item.course.code)}</span></td>
              <td>${escapeHtml(item.course.category || "—")}${item.course.selectionType && item.course.selectionType !== "必修" ? `<span class="cell-note">${escapeHtml(item.course.selectionType)} · 参与评价</span>` : ""}${item.course.selectionOptions?.length ? `<span class="cell-note">${item.course.selectionOptions.map(escapeHtml).join(" / ")}</span>` : ""}</td>
              <td><span class="level-chip level-${String(item.level).toLowerCase()}">${escapeHtml(item.level)}</span><span class="cell-note">原始支撑关系</span></td>
              <td>${item.records.length ? `<strong>${percentage(courseValue)}</strong><span class="cell-note">${item.records.length}条记录</span>` : '<span class="status neutral">暂无本年级数据</span>'}</td>
              <td><label class="archive-toggle"><input id="evaluation-selected-${escapeHtml(item.courseId)}" class="evaluation-course-toggle" type="checkbox" ${item.evaluationSelected ? "checked" : ""} ${canEdit ? "" : "disabled"} /><span>${item.evaluationSelected ? "参与评价" : "不参与"}</span></label></td>
              <td><div class="weight-input-wrap"><input id="evaluation-weight-${escapeHtml(item.courseId)}" class="evaluation-weight-input" type="number" min="0" max="100" step="0.1" value="${weightPercent.toFixed(2).replace(/\.00$/, "")}" ${item.evaluationSelected && canEdit ? "" : "disabled"} /><span>%</span></div></td>
              <td><span class="status ${item.evaluationConfiguredByUserId ? "ok" : "pending"}">${escapeHtml(item.evaluationSource || "未配置")}</span></td>
            </tr>`;
          }).join("") || '<tr><td colspan="7" class="empty-cell">该指标点没有培养方案支撑课程</td></tr>'}</tbody>
        </table>
      </div>
      <div class="evaluation-config-footer">
        <span>未勾选课程即使有评价资料，也不会进入该指标点和毕业要求汇总。</span>
        <div>
          <a class="secondary-button" href="/api/evaluation-matrix.xlsx?planVersionId=${encodeURIComponent(state.selectedPlanId)}">导出评价配置 Excel</a>
          ${canEdit ? '<button id="saveEvaluationConfiguration" class="primary">保存本指标点配置</button>' : '<span class="status neutral">当前角色仅可查看</span>'}
        </div>
      </div>
    </section>`;
}

function courseConfiguration() {
  const view = state.data.planView;
  if (!view.courses.length) return emptyPlanState();
  const teachers = [...(state.data.teachers || [])].sort((a, b) =>
    String(a.employeeNo).localeCompare(String(b.employeeNo), "zh-CN", { numeric: true }),
  );
  const activeAssignments = (state.data.courseAssignments || []).filter(
    (item) => item.planVersionId === state.selectedPlanId && item.active !== false,
  );
  const assignmentByCourse = new Map(activeAssignments.map((item) => [item.courseId, item]));
  const teacherLoads = activeAssignments.reduce((counts, item) => {
    counts[item.teacherId] = (counts[item.teacherId] || 0) + 1;
    return counts;
  }, {});
  const query = state.courseConfigurationFilter.trim().toLowerCase();
  const rows = view.courses
    .filter((course) => {
      const assignment = assignmentByCourse.get(course.id);
      if (state.courseConfigurationScope === "assigned" && !assignment) return false;
      if (state.courseConfigurationScope === "unassigned" && assignment) return false;
      if (state.courseConfigurationScope === "archiveEligible" && !course.archiveEligible) return false;
      if (state.courseConfigurationScope === "archiveRequired" && !course.archiveRequired) return false;
      return `${course.code}${course.name}${course.category}`.toLowerCase().includes(query);
    })
    .sort((a, b) => Number(a.sequence || 9999) - Number(b.sequence || 9999));
  const assignedCourseCount = new Set(activeAssignments.map((item) => item.courseId)).size;
  const archiveEligibleCount = view.courses.filter((item) => item.archiveEligible).length;
  const archiveRequiredCount = view.courses.filter((item) => item.archiveRequired).length;
  return `
    <div class="metric-grid">
      ${metric("评价支撑课程", view.courses.length, "原始支撑矩阵课程均可配置负责教师")}
      ${metric("已分配负责教师", assignedCourseCount, `${view.courses.length - assignedCourseCount} 门尚未分配`)}
      ${metric("可建立课程档案", archiveEligibleCount, "全部评价支撑课程均可配置")}
      ${metric("当前需建档", archiveRequiredCount, "由专业负责人逐门设置")}
    </div>
    <section class="stage-note top-gap"><strong>配置规则</strong><span>教师负责课程数量不设下限或固定值。培养方案原始支撑矩阵中的所有课程均可配置评价权重；专业负责人可自主决定负责教师及是否建立完整课程档案。</span></section>
    <section class="panel top-gap course-config-panel">
      <div class="panel-header material-toolbar">
        <div><h2>课程责任与档案范围</h2><p>每门课程设置一名负责教师；选择“暂不分配”可清空现有负责人</p></div>
        <div class="filter-row">
          <select id="courseConfigurationScope">
            <option value="all" ${state.courseConfigurationScope === "all" ? "selected" : ""}>全部课程</option>
            <option value="assigned" ${state.courseConfigurationScope === "assigned" ? "selected" : ""}>已分配教师</option>
            <option value="unassigned" ${state.courseConfigurationScope === "unassigned" ? "selected" : ""}>未分配教师</option>
            <option value="archiveEligible" ${state.courseConfigurationScope === "archiveEligible" ? "selected" : ""}>可建立档案</option>
            <option value="archiveRequired" ${state.courseConfigurationScope === "archiveRequired" ? "selected" : ""}>已设置建档</option>
          </select>
          <div class="search-box"><input id="courseConfigurationFilter" value="${escapeHtml(state.courseConfigurationFilter)}" placeholder="搜索课程名称或代码" /></div>
        </div>
      </div>
      ${state.courseConfigurationStatus ? `<p class="configuration-status">${escapeHtml(state.courseConfigurationStatus)}</p>` : ""}
      <div class="table-wrap">
        <table class="course-config-table"><thead><tr><th>课程</th><th>课程类别</th><th>开课学期</th><th>负责教师</th><th>建立课程档案</th><th>状态</th><th>操作</th></tr></thead>
        <tbody>${rows.map((course) => {
          const assignment = assignmentByCourse.get(course.id);
          return `<tr>
            <td><strong>${escapeHtml(course.name)}</strong><span class="cell-note">${escapeHtml(course.code)}</span></td>
            <td>${escapeHtml(course.category || "—")}</td>
            <td>${escapeHtml((course.offeredSemesters || []).map((semester) => `第${semester}学期`).join("、") || "—")}</td>
            <td><select id="config-teacher-${escapeHtml(course.id)}" class="course-teacher-select"><option value="">暂不分配</option>${teachers.map((teacher) => `<option value="${escapeHtml(teacher.id)}" ${assignment?.teacherId === teacher.id ? "selected" : ""}>${escapeHtml(teacher.name)} · ${escapeHtml(teacher.employeeNo)} · ${teacherLoads[teacher.id] || 0}门</option>`).join("")}</select></td>
            <td><label class="archive-toggle ${course.archiveEligible ? "" : "is-disabled"}"><input id="config-archive-${escapeHtml(course.id)}" type="checkbox" ${course.archiveRequired ? "checked" : ""} ${course.archiveEligible ? "" : "disabled"} /><span>${course.archiveEligible ? (course.archiveRequired ? "需要建档" : "不建档") : "不在允许范围"}</span></label></td>
            <td>${assignment ? `<span class="status ok">${escapeHtml(assignment.status)}</span><span class="cell-note">${escapeHtml(assignment.sourceType)}</span>` : '<span class="status neutral">未分配</span>'}</td>
            <td><button class="primary compact-action" data-save-course-configuration="${escapeHtml(course.id)}">保存</button></td>
          </tr>`;
        }).join("") || '<tr><td colspan="7" class="empty-cell">没有符合筛选条件的课程</td></tr>'}</tbody></table>
      </div>
    </section>`;
}

function planCourses() {
  const courseScope = currentRole()?.id === "role-teacher" ? assignedCourseIds() : null;
  return state.data.courses
    .filter((item) => item.planVersionId === state.selectedPlanId)
    .filter((item) => item.participatesInAttainment !== false)
    .filter((item) => !courseScope || courseScope.has(item.id))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), "zh-CN", { numeric: true }));
}

function courseById(courseId) {
  return state.data.courses.find((item) => item.id === courseId);
}

function average(values) {
  const valid = values.map(Number).filter(Number.isFinite);
  return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null;
}

function percentage(value) {
  return value == null ? "—" : `${(Number(value) * 100).toFixed(1)}%`;
}

function cohortLabel() {
  return `${state.selectedCohortYear}级`;
}

function formatSize(bytes) {
  const value = Number(bytes || 0);
  if (value < 1024) return `${value} B`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} MB`;
  return `${(value / 1024 ** 3).toFixed(1)} GB`;
}

function evidenceLink(item, label = "打开") {
  if (item.isDirectory) {
    return `<button type="button" class="link-button" data-open-folder-path="${escapeHtml(item.path)}">${escapeHtml(label === "打开" ? "打开文件夹" : label)}</button>`;
  }
  return `<a class="link-button" href="/api/evidence/file?id=${encodeURIComponent(item.id)}" target="_blank" rel="noreferrer">${escapeHtml(label)}</a>`;
}

function evidenceNameCell(item) {
  if (!item.isDirectory) return escapeHtml(item.name);
  return `<div class="student-folder-entry"><strong>${escapeHtml(item.studentName || item.name)}</strong><small>${escapeHtml(item.path)}</small></div>`;
}

function evidenceSizeLabel(item) {
  return item.isDirectory ? `${Number(item.fileCount || 0)} 个文件` : formatSize(item.size);
}

function archiveTemplateSection(course = null, files = []) {
  if (course && !course.archiveRequired) {
    return `<section class="stage-note top-gap"><strong>无需建立完整课程档案</strong><span>专业负责人未将该课程纳入课程档案范围；课程目标、支撑关系和达成评价仍可正常查看。</span></section>`;
  }
  const templates = (state.data.materialTemplates || []).filter(
    (template) => !course || template.id === course.archiveTemplateId,
  );
  if (!templates.length) return "";
  return `<section class="panel top-gap archive-templates">
    <div class="panel-header"><div><h2>${course ? "课程档案清单" : "课程档案归档标准"}</h2><p>${course ? `${escapeHtml(course.name)}按“${escapeHtml(course.archiveType || "理论课程")}”模板归档` : "理论课程参照机械原理，实践环节参照毕业设计；后续上传资料继续沿用相同目录结构"}</p></div></div>
    <div class="archive-template-grid">${templates.map((template) => {
      const presentCodes = new Set(files.map((item) => String(item.archiveItemCode || "")).filter(Boolean));
      const completed = template.items.filter((item) => presentCodes.has(String(item.code))).length;
      return `<article class="archive-template-card">
        <header><div><span>${escapeHtml(template.scope)}</span><h3>${escapeHtml(template.name)}</h3></div>${course ? `<strong>${completed}/${template.items.length}</strong>` : `<strong>${template.items.length} 类</strong>`}</header>
        <div class="archive-reference"><span>参照目录</span><code>${escapeHtml(template.referencePath || "待配置")}</code>${template.referencePath ? `<button type="button" class="text-button" data-open-folder-path="${escapeHtml(template.referencePath)}">打开目录</button>` : ""}</div>
        <ol class="archive-checklist">${template.items.map((item) => {
          const present = presentCodes.has(String(item.code));
          return `<li class="${course ? (present ? "is-complete" : "is-missing") : ""}"><span>${escapeHtml(item.code)}</span><div><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.materialType)}</small></div>${course ? `<em>${present ? "已归档" : "待补充"}</em>` : ""}</li>`;
        }).join("")}</ol>
      </article>`;
    }).join("")}</div>
  </section>`;
}

async function openWorkspaceFolder(button) {
  const folderPath = button.dataset.openFolderPath;
  if (!folderPath) return;
  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = "正在打开...";
  try {
    const response = await fetch("/api/open-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: folderPath }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "无法打开文件夹");
    button.textContent = "已打开";
    window.setTimeout(() => {
      button.disabled = false;
      button.textContent = originalLabel;
    }, 1600);
  } catch (error) {
    button.disabled = false;
    button.textContent = originalLabel;
    window.alert(error.message);
  }
}

function attainmentOverview() {
  const view = state.data.planView;
  const records = state.data.attainmentRecords.filter(
    (item) =>
      item.planVersionId === state.selectedPlanId &&
      Number(item.cohortYear) === Number(state.selectedCohortYear) &&
      Number.isFinite(Number(item.value)),
  );
  const recordMap = new Map();
  records.forEach((record) => {
    const key = `${record.indicatorId}:${record.courseId}`;
    if (!recordMap.has(key)) recordMap.set(key, []);
    recordMap.get(key).push(record);
  });
  const evaluationByIndicator = new Map();
  (view.evaluationLinks || [])
    .filter((item) => item.evaluationSelected)
    .forEach((item) => {
      if (!evaluationByIndicator.has(item.indicatorId)) evaluationByIndicator.set(item.indicatorId, []);
      evaluationByIndicator.get(item.indicatorId).push(item);
    });
  return view.requirements.map((requirement) => {
    const indicators = view.indicators.filter((item) => item.requirementId === requirement.id);
    const indicatorResults = indicators.map((indicator) => {
      const configuredCourses = evaluationByIndicator.get(indicator.id) || [];
      const configuredWeight = configuredCourses.reduce(
        (sum, item) => sum + Number(item.evaluationWeight || 0),
        0,
      );
      const courseResults = configuredCourses.map((item) => {
        const rows = recordMap.get(`${indicator.id}:${item.courseId}`) || [];
        return {
          ...item,
          records: rows,
          value: average(rows.map((record) => record.value)),
        };
      });
      const availableCourses = courseResults.filter((item) => item.value != null);
      const availableWeight = availableCourses.reduce(
        (sum, item) => sum + Number(item.evaluationWeight || 0),
        0,
      );
      const value = availableWeight
        ? availableCourses.reduce(
            (sum, item) => sum + item.value * Number(item.evaluationWeight || 0),
            0,
          ) / availableWeight
        : null;
      return {
        indicator,
        configuredCourses,
        configuredWeight,
        configurationComplete:
          configuredCourses.length > 0 && Math.abs(configuredWeight - 1) <= 0.001,
        courseResults,
        availableCourses,
        availableWeight,
        dataCoverage: configuredWeight ? Math.min(1, availableWeight / configuredWeight) : 0,
        records: availableCourses.flatMap((item) => item.records),
        value,
      };
    });
    const available = indicatorResults.filter((item) => item.value != null);
    const availableIndicatorWeight = available.reduce(
      (sum, item) => sum + Number(item.indicator.weight || 1),
      0,
    );
    const value = availableIndicatorWeight
      ? available.reduce(
          (sum, item) => sum + item.value * Number(item.indicator.weight || 1),
          0,
        ) / availableIndicatorWeight
      : null;
    const lowest = available.length ? [...available].sort((a, b) => a.value - b.value)[0] : null;
    const threshold = Number(requirement.threshold || 0.7);
    const configured = indicatorResults.filter((item) => item.configurationComplete);
    const dataCoverage = indicators.length
      ? indicatorResults.reduce((sum, item) => sum + item.dataCoverage, 0) / indicators.length
      : 0;
    const complete =
      configured.length === indicators.length &&
      available.length === indicators.length &&
      indicatorResults.every((item) => item.dataCoverage >= 0.999);
    let status = "无数据";
    let statusClass = "neutral";
    if (!configured.length) {
      status = "评价方案待配置";
      statusClass = "neutral";
    } else if (value != null && !complete) {
      status = value >= threshold ? "阶段达成" : "阶段预警";
      statusClass = value >= threshold ? "pending" : "bad";
    } else if (value != null) {
      status = value >= threshold ? "达成" : "未达成";
      statusClass = value >= threshold ? "ok" : "bad";
    }
    return {
      requirement,
      indicators,
      indicatorResults,
      configured,
      available,
      value,
      lowest,
      threshold,
      dataCoverage,
      status,
      statusClass,
      recordCount: available.reduce((sum, item) => sum + item.records.length, 0),
      evaluationCourseCount: indicatorResults.reduce(
        (sum, item) => sum + item.configuredCourses.length,
        0,
      ),
    };
  });
}

function courseEvaluation() {
  const view = state.data.planView;
  if (!view.requirements.length) return emptyPlanState();
  const courseScope = currentRole()?.id === "role-teacher" ? assignedCourseIds() : null;
  const query = state.courseEvaluationFilter.trim().toLowerCase();
  const evidence = state.data.evidence.filter((item) => item.planVersionId === state.selectedPlanId);
  const grouped = new Map();
  state.data.attainmentRecords
    .filter(
      (item) =>
        item.planVersionId === state.selectedPlanId &&
        Number(item.cohortYear) === Number(state.selectedCohortYear),
    )
    .forEach((record) => {
      if (!grouped.has(record.courseId)) grouped.set(record.courseId, []);
      grouped.get(record.courseId).push(record);
    });
  const rows = [...grouped.entries()]
    .map(([courseId, records]) => {
      const course = courseById(courseId);
      const sourcePaths = [...new Set(records.map((item) => item.sourcePath).filter(Boolean))];
      const cohorts = [...new Set(records.map((item) => item.cohortYear).filter(Boolean))].sort();
      const flags = [...new Set(records.map((item) => item.qualityFlag).filter(Boolean))];
      return {
        course,
        records,
        sourcePaths,
        cohorts,
        flags,
        indicators: [...new Set(records.map((item) => item.indicatorCode))].sort(),
        evaluationLinks: (view.selectedEvaluationLinks || []).filter((item) => item.courseId === courseId),
        value: average(records.map((item) => item.value)),
        evidenceCount: evidence.filter((item) => item.courseId === courseId).length,
      };
    })
    .filter(
      (item) =>
        item.course &&
        (!courseScope || courseScope.has(item.course.id)) &&
        `${item.course.code}${item.course.name}${item.indicators.join(" ")}`.toLowerCase().includes(query),
    )
    .sort((a, b) => a.course.name.localeCompare(b.course.name, "zh-CN"));
  const allValues = rows.map((item) => item.value).filter((value) => value != null);
  return `
    <div class="metric-grid">
      ${metric("评价年级", cohortLabel(), "与当前培养方案版本绑定")}
      ${metric("已解析课程", rows.length, "已有结构化课程评价结果")}
      ${metric("评价记录", rows.reduce((sum, item) => sum + item.records.length, 0), "课程—指标点—年级记录")}
      ${metric("阶段均值", percentage(average(allValues)), "仅对本年级已有数据计算")}
    </div>
    <section class="panel top-gap">
      <div class="panel-header">
        <div><h2>${cohortLabel()}课程达成评价汇总</h2><p>展示从本年级评价表解析出的课程—指标点结果，原始评价文件可直接追溯</p></div>
        <div class="search-box"><input id="courseEvaluationFilter" value="${escapeHtml(state.courseEvaluationFilter)}" placeholder="搜索课程或指标点" /></div>
      </div>
      <div class="stage-note"><strong>计算口径</strong><span>同一年级、同一指标点存在多个班级记录时先展示记录均值；其他年级和未标注年级的数据不进入本次计算。</span></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>课程</th><th>评价年级</th><th>课程评价指标点</th><th>进入毕业要求汇总</th><th>评价记录</th><th>阶段均值</th><th>资料数</th><th>数据质量</th><th>原始表</th></tr></thead>
          <tbody>${rows
            .map((item) => `<tr>
              <td><strong>${escapeHtml(item.course.name)}</strong><span class="cell-note">${escapeHtml(item.course.code)}</span></td>
              <td>${escapeHtml(item.cohorts.length ? item.cohorts.map((year) => `${year}级`).join("、") : "未标注")}</td>
              <td>${escapeHtml(item.indicators.join("、"))}</td>
              <td>${item.evaluationLinks.length ? item.evaluationLinks.map((link) => `<span class="evaluation-use-tag">${escapeHtml(link.indicatorCode)} · ${percentage(link.evaluationWeight)}</span>`).join(" ") : '<span class="status neutral">当前未选用</span>'}</td>
              <td>${item.records.length}</td>
              <td><strong>${percentage(item.value)}</strong></td>
              <td>${item.evidenceCount}</td>
              <td><span class="status ${item.flags.includes("差异") ? "bad" : "ok"}">${escapeHtml(item.flags.join("、") || "已解析")}</span></td>
              <td>${item.sourcePaths[0] ? fileLink(item.sourcePaths[0], "查看", "link-button") : '<span class="muted">—</span>'}</td>
            </tr>`)
            .join("") || '<tr><td colspan="9" class="empty-cell">暂无符合条件的课程评价记录</td></tr>'}</tbody>
        </table>
      </div>
    </section>`;
}

function attainment() {
  const view = state.data.planView;
  if (!view.requirements.length) return emptyPlanState();
  const results = attainmentOverview();
  const available = results.filter((item) => item.value != null);
  const coveredIndicators = results.reduce((sum, item) => sum + item.available.length, 0);
  const configuredIndicators = results.reduce((sum, item) => sum + item.configured.length, 0);
  return `
    <div class="metric-grid">
      ${metric("评价年级", cohortLabel(), `${escapeHtml(view.plan.name)}独立评价`)}
      ${metric("已配置指标点", configuredIndicators, `共 ${view.indicators.length} 个指标点`)}
      ${metric("已有数据指标点", coveredIndicators, "仅统计已选评价课程")}
      ${metric("阶段总体均值", percentage(average(available.map((item) => item.value))), "按评价课程权重汇总")}
    </div>
    <section class="panel top-gap">
      <div class="panel-header"><div><h2>${cohortLabel()}毕业要求阶段达成情况</h2><p>已选课程评价值 × 指标点评价权重 → 指标点达成值 → 毕业要求达成值</p></div><span class="status pending">按年级计算</span></div>
      <div class="stage-note warning"><strong>结果说明</strong><span>仅专业负责人勾选的评价课程进入汇总，培养方案中其他支撑课程不参与计算。某门已选课程暂无本年级数据时不计0分，但会降低数据覆盖率并标记为阶段结果。</span></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>编号</th><th>毕业要求</th><th>评价配置</th><th>数据权重覆盖</th><th>评价记录</th><th>阶段值</th><th>最低指标点</th><th>阈值</th><th>状态</th></tr></thead>
          <tbody>${results.map((item) => `<tr>
            <td class="code-cell">${escapeHtml(item.requirement.code)}</td>
            <td><strong>${escapeHtml(item.requirement.name)}</strong></td>
            <td><strong>${item.configured.length} / ${item.indicators.length}</strong><span class="cell-note">${item.evaluationCourseCount}个课程评价项</span></td>
            <td><div class="coverage"><span style="width:${item.dataCoverage * 100}%"></span></div><small>${percentage(item.dataCoverage)}</small></td>
            <td>${item.recordCount}</td>
            <td><strong>${percentage(item.value)}</strong></td>
            <td>${item.lowest ? `${escapeHtml(item.lowest.indicator.code)} · ${percentage(item.lowest.value)}` : "—"}</td>
            <td>${percentage(item.threshold)}</td>
            <td><span class="status ${item.statusClass}">${item.status}</span></td>
          </tr>`).join("")}</tbody>
        </table>
      </div>
    </section>`;
}

function materials() {
  const view = state.data.planView;
  const courses = planCourses().filter((item) => item.archiveRequired === true);
  const courseScope = new Set(courses.map((item) => item.id));
  const restrictToTeacher = currentRole()?.id === "role-teacher";
  const planEvidence = state.data.evidence.filter(
    (item) =>
      item.planVersionId === state.selectedPlanId &&
      courseScope.has(item.courseId),
  );
  if (!view.requirements.length && !courses.length) return emptyPlanState();
  const materialTypes = [...new Set(planEvidence.map((item) => item.materialType).filter(Boolean))].sort((a, b) => a.localeCompare(b, "zh-CN"));
  const query = state.materialFilter.trim().toLowerCase();
  const filtered = planEvidence
    .filter((item) => state.materialCourseId === "all" || item.courseId === state.materialCourseId)
    .filter((item) => state.materialType === "all" || item.materialType === state.materialType)
    .filter((item) => state.materialArchiveType === "all" || item.archiveType === state.materialArchiveType)
    .filter((item) => `${item.courseName}${item.materialType}${item.name}${item.studentName || ""}${item.path || ""}${(item.requirementCodes || []).join(" ")}`.toLowerCase().includes(query));
  const pageSize = 40;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  state.materialPage = Math.min(state.materialPage, pageCount);
  const rows = filtered.slice((state.materialPage - 1) * pageSize, state.materialPage * pageSize);
  const canUpload = can("evidence.upload") && state.selectedPlanId === "p2022" && courses.length > 0;
  return `
    <div class="metric-grid">
      ${metric("资料总数", planEvidence.length, "已建立可追溯文件索引")}
      ${metric("理论课程档案", courses.filter((item) => item.archiveType === "理论课程").length, "理论课程采用机械原理档案模板")}
      ${metric("实践环节档案", courses.filter((item) => item.archiveType === "实践环节").length, "采用毕业设计档案模板")}
      ${metric("学生成果文件夹", planEvidence.filter((item) => item.isDirectory).length, "只显示姓名与文件夹路径")}
    </div>
    ${archiveTemplateSection()}
    ${canUpload ? `
      <section class="panel top-gap upload-panel">
        <div class="panel-header"><div><h2>上传课程档案资料</h2><p>${restrictToTeacher ? "仅可选择本人负责且已设置建档的课程" : "仅展示专业负责人已设置建档的课程"}，可归档大纲、考核材料、学生成果、达成评价表和改进记录</p></div><span class="status ok">支持后续补充</span></div>
        <form id="evidenceUploadForm" class="upload-grid">
          <label><span>课程</span><select id="uploadCourseId" required><option value="">请选择课程</option>${courses.map((course) => `<option value="${escapeHtml(course.id)}">${escapeHtml(course.name)}${course.code ? ` · ${escapeHtml(course.code)}` : ""}</option>`).join("")}</select></label>
          <label><span>资料类别</span><select id="uploadMaterialType" required>${["课程大纲", "达成评价表", "课程考核材料", "学生学习成果", "教学过程材料", "审核审查材料", "持续改进材料", "其他支撑材料"].map((type) => `<option>${type}</option>`).join("")}</select></label>
          <label><span>适用年级</span><select id="uploadCohort"><option value="">培养方案共享资料</option>${availableCohorts().map((item) => `<option value="${item.gradeYear}" ${Number(item.gradeYear) === Number(state.selectedCohortYear) ? "selected" : ""}>${escapeHtml(item.name)}</option>`).join("")}</select></label>
          <label class="upload-file"><span>文件</span><input id="uploadFile" type="file" required accept=".doc,.docx,.pdf,.xls,.xlsx,.xlsm,.pptx,.zip,.png,.jpg,.jpeg,.txt,.csv" /></label>
          <label class="upload-note"><span>备注</span><input id="uploadNote" placeholder="材料说明或审核备注，可留空" /></label>
          <button class="primary upload-submit" type="submit">上传并归档</button>
        </form>
        ${state.uploadStatus ? `<p class="upload-status">${escapeHtml(state.uploadStatus)}</p>` : ""}
      </section>` : `
      <section class="stage-note top-gap"><strong>上传权限</strong><span>${state.selectedPlanId === "p2022" ? "当前角色可查询材料，但没有上传权限。" : "草稿或待导入方案发布课程体系后，方可上传该版本课程资料。"}</span></section>`}
    <section class="panel top-gap">
      <div class="panel-header material-toolbar">
        <div><h2>${restrictToTeacher ? "我的课程资料库" : "课程资料库"}</h2><p>当前筛选 ${filtered.length} 份，按课程和资料类别归档</p></div>
        <div class="filter-row">
          <select id="materialCourseFilter"><option value="all">全部课程</option>${courses.map((course) => `<option value="${course.id}" ${state.materialCourseId === course.id ? "selected" : ""}>${escapeHtml(course.name)}</option>`).join("")}</select>
          <select id="materialArchiveTypeFilter"><option value="all">全部课程类型</option>${["理论课程", "实践环节"].map((type) => `<option value="${type}" ${state.materialArchiveType === type ? "selected" : ""}>${type}</option>`).join("")}</select>
          <select id="materialTypeFilter"><option value="all">全部资料类别</option>${materialTypes.map((type) => `<option value="${escapeHtml(type)}" ${state.materialType === type ? "selected" : ""}>${escapeHtml(type)}</option>`).join("")}</select>
          <div class="search-box"><input id="materialFilter" value="${escapeHtml(state.materialFilter)}" placeholder="搜索文件、课程或毕业要求" /></div>
        </div>
      </div>
      <div class="table-wrap">
        <table><thead><tr><th>课程</th><th>档案类型</th><th>资料类别</th><th>文件/学生</th><th>适用年级</th><th>关联毕业要求</th><th>数量/大小</th><th>来源</th><th>查看</th></tr></thead>
        <tbody>${rows.map((item) => `<tr>
          <td><strong>${escapeHtml(item.courseName || "培养方案层")}</strong></td>
          <td>${escapeHtml(item.archiveType || "方案级")}</td>
          <td><span class="material-type">${escapeHtml(item.materialType)}</span></td>
          <td class="file-name-cell">${evidenceNameCell(item)}</td>
          <td>${escapeHtml((item.cohortYears || []).map((year) => `${year}级`).join("、") || "方案共享")}</td>
          <td>${escapeHtml((item.requirementCodes || []).join("、") || "方案级")}</td>
          <td>${evidenceSizeLabel(item)}</td>
          <td>${item.isUploaded ? '<span class="status ok">后续上传</span>' : '<span class="status neutral">原始资料</span>'}</td>
          <td>${evidenceLink(item)}</td>
        </tr>`).join("") || '<tr><td colspan="9" class="empty-cell">没有符合条件的资料</td></tr>'}</tbody></table>
      </div>
      ${pagination("material", state.materialPage, pageCount, filtered.length)}
    </section>`;
}

function review() {
  const view = state.data.planView;
  if (!view.requirements.length) return emptyPlanState();
  let requirement = view.requirements.find((item) => item.id === state.reviewRequirementId);
  if (!requirement) requirement = view.requirements[0];
  state.reviewRequirementId = requirement.id;
  const indicators = view.indicators.filter((item) => item.requirementId === requirement.id);
  const indicatorIds = new Set(indicators.map((item) => item.id));
  const links = view.links.filter((item) => indicatorIds.has(item.indicatorId));
  const courseIds = new Set(links.map((item) => item.courseId));
  const selectedEvaluationPairs = new Set(
    (view.selectedEvaluationLinks || [])
      .filter((item) => indicatorIds.has(item.indicatorId))
      .map((item) => `${item.courseId}:${item.indicatorId}`),
  );
  const records = state.data.attainmentRecords.filter(
    (item) =>
      item.planVersionId === state.selectedPlanId &&
      indicatorIds.has(item.indicatorId) &&
      selectedEvaluationPairs.has(`${item.courseId}:${item.indicatorId}`) &&
      Number(item.cohortYear) === Number(state.selectedCohortYear),
  );
  const query = state.reviewFilter.trim().toLowerCase();
  const evidence = state.data.evidence
    .filter((item) => item.planVersionId === state.selectedPlanId)
    .filter((item) => item.category === "培养方案" || courseIds.has(item.courseId) || (item.requirementCodes || []).map(String).includes(String(requirement.code)))
    .filter((item) => !(item.cohortYears || []).length || (item.cohortYears || []).map(Number).includes(Number(state.selectedCohortYear)))
    .filter((item) => `${item.courseName}${item.materialType}${item.name}`.toLowerCase().includes(query));
  const pageSize = 35;
  const pageCount = Math.max(1, Math.ceil(evidence.length / pageSize));
  state.reviewPage = Math.min(state.reviewPage, pageCount);
  const evidenceRows = evidence.slice((state.reviewPage - 1) * pageSize, state.reviewPage * pageSize);
  const courses = [...courseIds].map(courseById).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  const courseRows = courses.map((course) => {
    const courseLinks = links.filter((item) => item.courseId === course.id);
    const evaluationLinks = (view.selectedEvaluationLinks || []).filter(
      (item) => item.courseId === course.id && indicatorIds.has(item.indicatorId),
    );
    const evaluationIndicatorIds = new Set(evaluationLinks.map((item) => item.indicatorId));
    const files = state.data.evidence.filter(
      (item) =>
        item.planVersionId === state.selectedPlanId &&
        item.courseId === course.id &&
        (!(item.cohortYears || []).length || (item.cohortYears || []).map(Number).includes(Number(state.selectedCohortYear))),
    );
    const courseRecords = records.filter(
      (item) => item.courseId === course.id && evaluationIndicatorIds.has(item.indicatorId),
    );
    const syllabusCount = files.filter((item) => item.materialType === "课程大纲").length;
    const evaluationCount = files.filter((item) => item.materialType === "达成评价表").length;
    const template = (state.data.materialTemplates || []).find((item) => item.id === course.archiveTemplateId);
    const presentCodes = new Set(files.map((item) => String(item.archiveItemCode || "")).filter(Boolean));
    const templateCompleted = template?.items.filter((item) => presentCodes.has(String(item.code))).length || 0;
    return { course, courseLinks, evaluationLinks, files, courseRecords, syllabusCount, evaluationCount, template, templateCompleted };
  });
  const completeCourses = courseRows.filter((item) => item.syllabusCount && item.evaluationCount).length;
  return `
    <section class="expert-note">
      <div><strong>评审专家只读材料入口</strong><p>当前材料范围：${escapeHtml(view.plan.name)}、${cohortLabel()}、毕业要求${escapeHtml(requirement.code)}。其他年级评价结果不会混入。</p></div>
      <a class="secondary-button" href="/api/evidence.csv?planVersionId=${encodeURIComponent(state.selectedPlanId)}&requirementCode=${encodeURIComponent(requirement.code)}&cohortYear=${encodeURIComponent(state.selectedCohortYear)}">导出本年级材料目录</a>
    </section>
    <section class="panel top-gap">
      <div class="panel-header review-toolbar">
        <div><h2>${cohortLabel()}毕业要求支撑材料包</h2><p>从毕业要求反向追溯指标点、支撑课程、本年级达成结果和原始材料</p></div>
        <select id="reviewRequirementFilter">${view.requirements.map((item) => `<option value="${item.id}" ${item.id === requirement.id ? "selected" : ""}>${escapeHtml(item.code)} ${escapeHtml(item.name)}</option>`).join("")}</select>
      </div>
      <div class="requirement-review-head">
        <span>${escapeHtml(requirement.code)}</span>
        <div><h3>${escapeHtml(requirement.name)}</h3><p>${escapeHtml(requirement.desc)}</p></div>
      </div>
      <div class="metric-grid inset-metrics">
        ${metric("指标点", indicators.length, indicators.map((item) => item.code).join("、"))}
        ${metric("支撑课程", courses.length, `${completeCourses} 门同时具备大纲与评价表`)}
        ${metric("评价记录", records.length, "与本毕业要求指标点关联")}
        ${metric("支撑文件", evidence.length, "含课程与培养方案层资料")}
      </div>
    </section>
    <section class="panel top-gap">
      <div class="panel-header"><div><h2>课程证据完整性</h2><p>先看每门支撑课程是否具备大纲、达成评价表及其他过程材料</p></div></div>
      <div class="table-wrap compact-table"><table><thead><tr><th>课程</th><th>档案类型</th><th>支撑指标点</th><th>评价用途</th><th>模板归档</th><th>大纲</th><th>评价表</th><th>其他资料</th><th>评价记录</th><th>完整性</th></tr></thead>
      <tbody>${courseRows.map((item) => `<tr>
        <td><strong>${escapeHtml(item.course.name)}</strong></td>
        <td>${escapeHtml(item.course.archiveType || "理论课程")}</td>
        <td>${item.courseLinks.map((link) => `${escapeHtml(link.indicatorCode)}(${escapeHtml(link.level)})`).join("、")}</td>
        <td>${item.evaluationLinks.length ? item.evaluationLinks.map((link) => `<span class="evaluation-use-tag">${escapeHtml(link.indicatorCode)} · ${percentage(link.evaluationWeight)}</span>`).join(" ") : '<span class="status neutral">不参与汇总</span>'}</td>
        <td>${item.template ? `${item.templateCompleted}/${item.template.items.length}` : "—"}</td>
        <td>${item.syllabusCount}</td><td>${item.evaluationCount}</td><td>${Math.max(0, item.files.length - item.syllabusCount - item.evaluationCount)}</td><td>${item.courseRecords.length}</td>
        <td><span class="status ${item.syllabusCount && item.evaluationCount ? "ok" : "pending"}">${item.syllabusCount && item.evaluationCount ? "基本齐备" : "待补充"}</span></td>
      </tr>`).join("")}</tbody></table></div>
    </section>
    <section class="panel top-gap">
      <div class="panel-header material-toolbar">
        <div><h2>全部支撑文件</h2><p>当前毕业要求下共 ${evidence.length} 份可打开材料</p></div>
        <div class="search-box"><input id="reviewFilter" value="${escapeHtml(state.reviewFilter)}" placeholder="搜索课程、文件或资料类别" /></div>
      </div>
      <div class="table-wrap"><table><thead><tr><th>课程</th><th>资料类别</th><th>文件</th><th>指标点</th><th>大小</th><th>查看</th></tr></thead>
      <tbody>${evidenceRows.map((item) => `<tr><td><strong>${escapeHtml(item.courseName || "培养方案层")}</strong></td><td><span class="material-type">${escapeHtml(item.materialType)}</span></td><td class="file-name-cell">${evidenceNameCell(item)}</td><td>${escapeHtml((item.indicatorCodes || []).filter((code) => String(code).startsWith(`${requirement.code}.`)).join("、") || "—")}</td><td>${evidenceSizeLabel(item)}</td><td>${evidenceLink(item)}</td></tr>`).join("")}</tbody></table></div>
      ${pagination("review", state.reviewPage, pageCount, evidence.length)}
    </section>`;
}

function improvement() {
  const risks = attainmentOverview().filter((item) => item.value == null || item.value < item.threshold || item.configured.length < item.indicators.length || item.dataCoverage < 0.999);
  return `
    <section class="panel">
      <div class="panel-header"><div><h2>${cohortLabel()}持续改进闭环</h2><p>本年级评价发现的问题独立落实到原因、措施、责任、期限和下一轮验证</p></div><span class="status pending">按年级改进</span></div>
      <div class="closed-loop">
        ${pipelineStep("1", "评价与取证", "课程/毕业要求")}${pipelineArrow()}
        ${pipelineStep("2", "问题识别", "短板指标点")}${pipelineArrow()}
        ${pipelineStep("3", "原因分析", "课程与考核")}${pipelineArrow()}
        ${pipelineStep("4", "措施执行", "责任人与期限")}${pipelineArrow()}
        ${pipelineStep("5", "效果验证", "下一评价周期")}
      </div>
    </section>
    <section class="panel top-gap">
      <div class="panel-header"><div><h2>${cohortLabel()}待确认改进线索</h2><p>系统依据本年级阶段评价覆盖与阈值自动发现，需由专业负责人审核后立项</p></div><span class="status pending">${risks.length} 项</span></div>
      <div class="table-wrap"><table><thead><tr><th>毕业要求</th><th>当前情况</th><th>问题类型</th><th>建议任务</th><th>状态</th></tr></thead><tbody>
        ${risks.map((item) => `<tr><td><strong>${escapeHtml(item.requirement.code)} ${escapeHtml(item.requirement.name)}</strong></td><td>${item.configured.length}/${item.indicators.length} 个指标点已配置，数据覆盖 ${percentage(item.dataCoverage)}，阶段值 ${percentage(item.value)}</td><td>${item.value != null && item.value < item.threshold ? "达成度低于阈值" : "评价配置或证据覆盖不足"}</td><td>核查指标点评价课程、权重、评价表与考核材料，形成原因分析和改进措施</td><td><span class="status neutral">待立项</span></td></tr>`).join("") || '<tr><td colspan="5" class="empty-cell">当前未发现待确认线索</td></tr>'}
      </tbody></table></div>
    </section>`;
}

function reports() {
  const view = state.data.planView;
  if (!view.requirements.length) return emptyPlanState();
  return `
    <div class="report-grid">
      <section class="panel report-item"><h2>课程支撑矩阵</h2><p>导出当前培养方案下课程对34个评价指标点的H/M/L支撑关系。</p><a class="primary" href="/api/matrix.csv?planVersionId=${encodeURIComponent(state.selectedPlanId)}">导出 CSV</a></section>
      <section class="panel report-item"><h2>指标点评价配置</h2><p>按毕业要求和指标点分类导出实际采用的评价课程、培养方案支撑强度及评价权重。</p><a class="primary" href="/api/evaluation-matrix.xlsx?planVersionId=${encodeURIComponent(state.selectedPlanId)}">导出 Excel</a></section>
      <section class="panel report-item"><h2>课程资料总目录</h2><p>导出全部大纲、评价表、考核材料、学生成果与持续改进材料索引。</p><a class="primary" href="/api/evidence.csv?planVersionId=${encodeURIComponent(state.selectedPlanId)}">导出 CSV</a></section>
      <section class="panel report-item"><h2>${cohortLabel()}毕业要求评审目录</h2><p>按毕业要求分别导出本年级指标点、支撑课程及证据文件目录。</p><select id="reportRequirementFilter">${view.requirements.map((item) => `<option value="${item.code}">${escapeHtml(item.code)} ${escapeHtml(item.name)}</option>`).join("")}</select><a id="reportRequirementExport" class="primary" href="/api/evidence.csv?planVersionId=${encodeURIComponent(state.selectedPlanId)}&requirementCode=1&cohortYear=${encodeURIComponent(state.selectedCohortYear)}">导出所选目录</a></section>
    </div>
    <section class="stage-note top-gap"><strong>后续报告模板</strong><span>正式版将接入课程目标达成评价报告、毕业要求达成分析报告、持续改进台账和专家评审材料包的Word/PDF模板。</span></section>`;
}

function pagination(scope, page, pageCount, total) {
  if (pageCount <= 1) return `<div class="pagination"><span>共 ${total} 条</span></div>`;
  return `<div class="pagination"><span>共 ${total} 条 · 第 ${page}/${pageCount} 页</span><div><button data-page-scope="${scope}" data-page-number="${Math.max(1, page - 1)}" ${page <= 1 ? "disabled" : ""}>上一页</button><button data-page-scope="${scope}" data-page-number="${Math.min(pageCount, page + 1)}" ${page >= pageCount ? "disabled" : ""}>下一页</button></div></div>`;
}

function access() {
  const teachers = state.data.teachers || [];
  const assignments = state.data.courseAssignments || [];
  const capabilityColumns = [
    { label: "课程评价", permissions: ["course.evaluate", "course.review"] },
    { label: "资料上传与检查", permissions: ["evidence.upload", "evidence.review"] },
    { label: "方案与矩阵维护", permissions: ["plan.manage", "requirement.manage", "matrix.manage"] },
    { label: "达成评价", permissions: ["attainment.calculate", "attainment.review"] },
    { label: "业务审批督办", permissions: ["plan.approve", "report.approve", "improvement.supervise"] },
    { label: "用户与系统管理", permissions: ["user.manage", "system.manage"] },
  ];
  return `
    <div class="role-card-grid">
      ${state.data.roles
        .map((role) => `<section class="role-card"><div class="role-card-head"><span>${escapeHtml(role.shortName)}</span><strong>${role.permissions.length}</strong></div><h2>${escapeHtml(role.name)}</h2><p>${escapeHtml(role.summary)}</p><small>${escapeHtml(role.scope)}</small></section>`)
        .join("")}
    </div>
    <section class="panel top-gap">
      <div class="panel-header"><div><h2>角色权限矩阵</h2><p>权限按角色和数据范围共同控制，业务审批与系统维护相互分离</p></div></div>
      <div class="table-wrap">
        <table class="permission-matrix">
          <thead><tr><th>角色</th><th>数据范围</th>${capabilityColumns.map((item) => `<th>${item.label}</th>`).join("")}</tr></thead>
          <tbody>${state.data.roles
            .map((role) => `<tr><td><strong>${escapeHtml(role.name)}</strong></td><td>${escapeHtml(role.scope)}</td>${capabilityColumns
              .map((column) => {
                const count = column.permissions.filter((permission) => role.permissions.includes(permission)).length;
                return `<td><span class="permission-mark ${count ? "yes" : "no"}">${count ? "✓" : "—"}</span>${count > 1 ? `<small>${count}项</small>` : ""}</td>`;
              })
              .join("")}</tr>`)
            .join("")}</tbody>
        </table>
      </div>
    </section>
    <section class="panel top-gap">
      <div class="panel-header"><div><h2>教师与课程分配</h2><p>教师不设固定课程数量，具体课程由专业负责人逐门分配</p></div><span class="status ok">${teachers.length} 名教师</span></div>
      <div class="table-wrap">
        <table><thead><tr><th>工号</th><th>姓名</th><th>默认角色</th><th>负责课程</th><th>分配状态</th><th>关联专业</th><th>状态</th></tr></thead><tbody>${teachers
          .map((teacher) => {
            const role = state.data.roles.find((item) => item.id === teacher.defaultRoleId);
            const teacherAssignments = assignments.filter((item) => item.teacherId === teacher.id && item.active !== false);
            const identified = teacherAssignments.filter((item) => item.status === "资料识别").length;
            const confirmed = teacherAssignments.filter((item) => item.status === "已确认").length;
            const majorNames = (teacher.majorIds || [])
              .map((majorId) => state.data.majors.find((item) => item.id === majorId)?.name)
              .filter(Boolean)
              .join("、");
            return `<tr><td class="code-cell">${escapeHtml(teacher.employeeNo)}</td><td><strong>${escapeHtml(teacher.name)}</strong></td><td>${escapeHtml(role?.name || "课程教师")}</td><td><strong>${teacherAssignments.length} 门</strong></td><td><span class="status ${teacherAssignments.length ? "ok" : "neutral"}">${identified} 资料识别 / ${confirmed} 人工分配</span></td><td>${escapeHtml(majorNames || "待分配")}</td><td><span class="status ok">${escapeHtml(teacher.status)}</span></td></tr>`;
          })
          .join("") || '<tr><td colspan="7" class="empty-cell">尚未导入教师名单</td></tr>'}</tbody></table>
      </div>
    </section>
    <div class="access-layout top-gap">
      <section class="panel">
        <div class="panel-header"><div><h2>用户授权</h2><p>教师工号账号与四类角色的数据边界</p></div><span class="status ok">${state.data.users.length} 个账号</span></div>
        <div class="table-wrap">
          <table><thead><tr><th>账号</th><th>用户</th><th>角色</th><th>授权范围</th><th>状态</th></tr></thead><tbody>${state.data.users
            .map((user) => {
              const role = state.data.roles.find((item) => item.id === user.roleId);
              return `<tr><td>${escapeHtml(user.account)}</td><td><strong>${escapeHtml(user.name)}</strong></td><td>${escapeHtml(role?.name)}</td><td>${escapeHtml(user.scope)}</td><td><span class="status ok">${escapeHtml(user.status)}</span></td></tr>`;
            })
            .join("")}</tbody></table>
        </div>
      </section>
      <section class="panel">
        <div class="panel-header"><div><h2>权限边界</h2><p>设计方案中的RBAC与数据域规则</p></div></div>
        <div class="boundary-list">
          <div><strong>课程教师</strong><p>不再区分授课教师和课程负责人；按专业负责人分配的课程开展评价，仅维护已设置建档的课程。</p></div>
          <div><strong>专业负责人</strong><p>逐门配置负责教师，并在培养方案全部矩阵支撑课程中自主确定需要建立课程档案的范围。</p></div>
          <div><strong>教学副院长</strong><p>负责审核、归档和督办，不直接代替教师录入成绩。</p></div>
          <div><strong>系统管理员</strong><p>维护账号、组织、字典、接口和审计，不审批业务评价结论。</p></div>
          <div><strong>评审专家</strong><p>不作为第五类内部角色长期建账，评审期间按专业、培养方案版本和有效期授予只读材料查询权限。</p></div>
        </div>
      </section>
    </div>`;
}

function sources() {
  const summary = state.data.importSummary;
  const plan = state.data.planView.plan;
  if (!plan.sourcePath) return emptyPlanState();
  return `
    <div class="source-grid">
      <section class="panel">
        <div class="panel-header"><div><h2>培养方案原件</h2><p>本轮数据权威来源</p></div></div>
        <div class="panel-body source-file">
          <div class="file-icon">W</div>
          <div><strong>${escapeHtml(plan.sourcePath || "尚未接入")}</strong><span>毕业要求、指标点、课程目录与支撑矩阵均从该文件解析</span></div>
          ${plan.sourcePath ? fileLink(plan.sourcePath, "打开原件", "primary") : ""}
        </div>
      </section>
      <section class="panel">
        <div class="panel-header"><div><h2>结构化解析结果</h2><p>培养方案与课程评价数据均保留原始来源</p></div></div>
        <div class="panel-body import-checks">
          ${checkRow("要求记录", summary.requirements, 13)}
          ${checkRow("指标记录", summary.indicators, 35)}
          ${checkRow("支撑课程", summary.matrixCourses, 58)}
          ${checkRow("原始矩阵关系", summary.matrixLinks, 157)}
        </div>
      </section>
    </div>
    <section class="panel top-gap">
      <div class="panel-header"><div><h2>达成评价口径</h2><p>校本要求与认证毕业要求分层处理</p></div><span class="status ok">规则已生效</span></div>
      <div class="evaluation-scope">
        <div><span>认证毕业要求</span><strong>${summary.evaluationRequirements}</strong><small>编号1-12</small></div>
        <div><span>评价指标点</span><strong>${summary.evaluationIndicators}</strong><small>排除指标0</small></div>
        <div><span>评价矩阵候选</span><strong>${summary.evaluationMatrixLinks}</strong><small>${summary.selectedEvaluationLinks} 条已选用于计算</small></div>
        <div><span>校本要求</span><strong>${escapeHtml(summary.excludedRequirementCodes.join("、"))}</strong><small>保留但不评价</small></div>
      </div>
    </section>
    <section class="panel top-gap">
      <div class="panel-header"><div><h2>课程大纲与评价资料</h2><p>资料已经按课程、资料类别、毕业要求和指标点建立索引</p></div><span class="status ok">未匹配 ${summary.evidenceUnmatched} 份</span></div>
      <div class="evaluation-scope">
        <div><span>大纲文件</span><strong>${summary.syllabusFiles}</strong><small>工作目录内DOCX/PDF全部归档</small></div>
        <div><span>结构化大纲</span><strong>${summary.syllabi}</strong><small>提取 ${summary.objectives} 个课程目标</small></div>
        <div><span>2022版年级记录</span><strong>${summary.attainmentRecordsInPlanCohorts}</strong><small>仅2022-2025级参与计算</small></div>
        <div><span>支撑文件</span><strong>${summary.evidenceFiles}</strong><small>可由专家直接检索</small></div>
      </div>
    </section>
    <section class="panel top-gap">
      <div class="panel-header"><div><h2>数据链状态</h2><p>已形成从培养方案到专家证据查询的完整框架</p></div></div>
      <div class="pipeline">
        ${pipelineStep("1", "培养方案", "已完成")}
        ${pipelineArrow()}
        ${pipelineStep("2", "毕业要求与指标点", "已完成")}
        ${pipelineArrow()}
        ${pipelineStep("3", "课程支撑矩阵", "已完成")}
        ${pipelineArrow()}
        ${pipelineStep("4", "课程评价与资料", "已接入")}
        ${pipelineArrow()}
        ${pipelineStep("5", "毕业要求达成", "阶段计算")}
      </div>
    </section>`;
}

function metric(label, value, note) {
  return `<section class="metric"><span>${label}</span><strong>${value}</strong><small>${note}</small></section>`;
}

function levelBar(code, label, value, total) {
  const width = total ? Math.round((value / total) * 100) : 0;
  return `<div class="level-row"><div><i class="legend-${code.toLowerCase()}">${code}</i><span>${label}</span></div><strong>${value}</strong><div class="bar"><span class="bar-${code.toLowerCase()}" style="width:${width}%"></span></div></div>`;
}

function fileLink(relativePath, label, className) {
  return `<a class="${className}" href="/api/file?path=${encodeURIComponent(relativePath)}" target="_blank" rel="noreferrer">${escapeHtml(label)}</a>`;
}

function checkRow(label, actual, expected) {
  const ok = actual === expected;
  return `<div><span class="check-icon ${ok ? "ok" : "bad"}">${ok ? "✓" : "!"}</span><span>${label}</span><strong>${actual}</strong><small>预期 ${expected}</small></div>`;
}

function pipelineStep(number, label, status, pending = false) {
  return `<div class="pipeline-step ${pending ? "is-pending" : ""}"><span>${number}</span><strong>${label}</strong><small>${status}</small></div>`;
}

function pipelineArrow() {
  return '<span class="pipeline-arrow">›</span>';
}

function readFileBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("无法读取所选文件"));
    reader.readAsDataURL(file);
  });
}

async function submitEvidenceUpload(event) {
  event.preventDefault();
  if (!can("evidence.upload")) return;
  const file = $("#uploadFile")?.files?.[0];
  if (!file) return;
  if (file.size > 30 * 1024 * 1024) {
    state.uploadStatus = "上传失败：单个文件不能超过30MB。";
    render();
    return;
  }
  const button = event.currentTarget.querySelector("button[type='submit']");
  button.disabled = true;
  button.textContent = "正在上传...";
  try {
    const dataBase64 = await readFileBase64(file);
    const response = await fetch("/api/evidence/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: currentUser()?.id,
        planVersionId: state.selectedPlanId,
        courseId: $("#uploadCourseId").value,
        materialType: $("#uploadMaterialType").value,
        cohortYear: $("#uploadCohort").value,
        note: $("#uploadNote").value,
        fileName: file.name,
        dataBase64,
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "上传失败");
    state.uploadStatus = `上传成功：${file.name} 已按课程和培养方案版本归档。`;
    await reloadPlan();
  } catch (error) {
    state.uploadStatus = `上传失败：${error.message}`;
    render();
  }
}

async function saveCourseConfiguration(button) {
  if (!can("course.configure")) return;
  const courseId = button.dataset.saveCourseConfiguration;
  const teacherSelect = document.getElementById(`config-teacher-${courseId}`);
  const archiveCheckbox = document.getElementById(`config-archive-${courseId}`);
  const course = courseById(courseId);
  if (!course || !teacherSelect || !archiveCheckbox) return;
  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = "保存中...";
  try {
    const response = await fetch("/api/course-configuration", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: currentUser()?.id,
        planVersionId: state.selectedPlanId,
        courseId,
        teacherId: teacherSelect.value,
        archiveRequired: archiveCheckbox.checked,
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "保存失败");
    const teacher = (state.data.teachers || []).find((item) => item.id === teacherSelect.value);
    state.courseConfigurationStatus = `${course.name}已保存：${teacher ? `负责教师为${teacher.name}` : "暂未分配负责教师"}，${archiveCheckbox.checked ? "需要建立课程档案" : "不建立课程档案"}。`;
    await reloadPlan();
  } catch (error) {
    state.courseConfigurationStatus = `保存失败：${error.message}`;
    button.disabled = false;
    button.textContent = originalLabel;
    render();
  }
}

function updateEvaluationWeightSummary() {
  const rows = [...document.querySelectorAll("[data-evaluation-candidate]")];
  let total = 0;
  let selectedCount = 0;
  rows.forEach((row) => {
    const checkbox = row.querySelector(".evaluation-course-toggle");
    const input = row.querySelector(".evaluation-weight-input");
    const label = checkbox?.closest("label")?.querySelector("span");
    if (!checkbox || !input) return;
    input.disabled = !checkbox.checked || !can("evaluation.configure");
    if (label) label.textContent = checkbox.checked ? "参与评价" : "不参与";
    if (checkbox.checked) {
      selectedCount += 1;
      total += Number(input.value || 0);
    }
  });
  const totalBadge = document.getElementById("evaluationWeightTotal");
  if (totalBadge) {
    totalBadge.textContent = `权重合计 ${total.toFixed(1)}%`;
    totalBadge.className = `status ${selectedCount && Math.abs(total - 100) <= 0.05 ? "ok" : selectedCount ? "bad" : "neutral"}`;
  }
  return { total, selectedCount };
}

async function saveEvaluationConfiguration(button) {
  if (!can("evaluation.configure")) return;
  const rows = [...document.querySelectorAll("[data-evaluation-candidate]")];
  const entries = rows.map((row) => {
    const courseId = row.dataset.evaluationCandidate;
    const selected = row.querySelector(".evaluation-course-toggle")?.checked === true;
    const weightPercent = Number(row.querySelector(".evaluation-weight-input")?.value || 0);
    return { courseId, selected, weight: selected ? weightPercent / 100 : 0 };
  });
  const selected = entries.filter((item) => item.selected);
  const total = selected.reduce((sum, item) => sum + item.weight, 0);
  if (selected.length && Math.abs(total - 1) > 0.0005) {
    state.evaluationConfigurationStatus = `保存失败：已选评价课程权重合计必须为100%，当前为${(total * 100).toFixed(1)}%。`;
    render();
    return;
  }
  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = "保存中...";
  try {
    const response = await fetch("/api/evaluation-configuration", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: currentUser()?.id,
        planVersionId: state.selectedPlanId,
        indicatorId: state.evaluationIndicatorId,
        entries,
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "保存失败");
    const indicator = state.data.planView.indicators.find((item) => item.id === state.evaluationIndicatorId);
    state.evaluationConfigurationStatus = `指标点${indicator?.code || ""}已保存：${selected.length}门课程参与评价，权重合计${selected.length ? "100%" : "0%（待配置）"}。`;
    await reloadPlan();
  } catch (error) {
    state.evaluationConfigurationStatus = `保存失败：${error.message}`;
    button.disabled = false;
    button.textContent = originalLabel;
    render();
  }
}

function bindPageEvents() {
  document.querySelectorAll("[data-page-link]").forEach((button) => {
    button.addEventListener("click", () => {
      state.page = button.dataset.pageLink;
      renderNav();
      render();
    });
  });
  document.querySelectorAll("[data-drill-requirement]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      state.drillRequirementId = button.dataset.drillRequirement;
      state.drillIndicatorId = "all";
      render();
      requestAnimationFrame(() => $("#requirementSupport")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    });
  });
  document.querySelectorAll("[data-drill-indicator]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      state.drillIndicatorId = button.dataset.drillIndicator;
      const indicator = state.data.planView.indicators.find((item) => item.id === state.drillIndicatorId);
      if (indicator) state.drillRequirementId = indicator.requirementId;
      render();
      requestAnimationFrame(() => $("#requirementSupport")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    });
  });
  document.querySelectorAll("[data-course-id]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedCourseId = button.dataset.courseId;
      state.page = "courseDetail";
      renderNav();
      render();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });
  document.querySelectorAll("[data-manage-course]").forEach((button) => {
    button.addEventListener("click", () => {
      state.materialCourseId = button.dataset.manageCourse;
      state.materialType = "all";
      state.materialArchiveType = "all";
      state.materialFilter = "";
      state.materialPage = 1;
      state.page = "materials";
      renderNav();
      render();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });
  $("#backToRequirements")?.addEventListener("click", () => {
    state.page = "requirements";
    renderNav();
    render();
    requestAnimationFrame(() => $("#requirementSupport")?.scrollIntoView({ block: "start" }));
  });
  $("#openAllCourseMaterials")?.addEventListener("click", () => {
    state.materialCourseId = state.selectedCourseId;
    state.materialType = "all";
    state.materialArchiveType = "all";
    state.materialFilter = "";
    state.materialPage = 1;
    state.page = "materials";
    renderNav();
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  $("#courseFilter")?.addEventListener("input", (event) => {
    state.courseFilter = event.target.value;
    render();
    $("#courseFilter")?.focus();
  });
  $("#curriculumRequirementFilter")?.addEventListener("change", (event) => {
    state.curriculumRequirementType = event.target.value;
    render();
  });
  $("#matrixFilter")?.addEventListener("input", (event) => {
    state.matrixFilter = event.target.value;
    render();
    $("#matrixFilter")?.focus();
  });
  $("#matrixRequirementFilter")?.addEventListener("change", (event) => {
    state.matrixRequirementId = event.target.value;
    render();
  });
  $("#evaluationRequirementFilter")?.addEventListener("change", (event) => {
    state.evaluationRequirementId = event.target.value;
    state.evaluationIndicatorId = "";
    state.evaluationConfigurationStatus = "";
    render();
  });
  $("#evaluationIndicatorFilter")?.addEventListener("change", (event) => {
    state.evaluationIndicatorId = event.target.value;
    state.evaluationConfigurationStatus = "";
    render();
  });
  document.querySelectorAll(".evaluation-course-toggle").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      const row = checkbox.closest("[data-evaluation-candidate]");
      const input = row?.querySelector(".evaluation-weight-input");
      if (checkbox.checked && input && Number(input.value || 0) <= 0) {
        const otherTotal = [...document.querySelectorAll("[data-evaluation-candidate]")]
          .filter((item) => item !== row && item.querySelector(".evaluation-course-toggle")?.checked)
          .reduce((sum, item) => sum + Number(item.querySelector(".evaluation-weight-input")?.value || 0), 0);
        input.value = String(Math.max(0, 100 - otherTotal).toFixed(1));
      }
      updateEvaluationWeightSummary();
    });
  });
  document.querySelectorAll(".evaluation-weight-input").forEach((input) => {
    input.addEventListener("input", updateEvaluationWeightSummary);
  });
  $("#saveEvaluationConfiguration")?.addEventListener("click", (event) => saveEvaluationConfiguration(event.currentTarget));
  $("#courseConfigurationFilter")?.addEventListener("input", (event) => {
    state.courseConfigurationFilter = event.target.value;
    render();
    $("#courseConfigurationFilter")?.focus();
  });
  $("#courseConfigurationScope")?.addEventListener("change", (event) => {
    state.courseConfigurationScope = event.target.value;
    render();
  });
  document.querySelectorAll("[data-save-course-configuration]").forEach((button) => {
    button.addEventListener("click", () => saveCourseConfiguration(button));
  });
  $("#courseEvaluationFilter")?.addEventListener("input", (event) => {
    state.courseEvaluationFilter = event.target.value;
    render();
    $("#courseEvaluationFilter")?.focus();
  });
  $("#materialCourseFilter")?.addEventListener("change", (event) => {
    state.materialCourseId = event.target.value;
    state.materialPage = 1;
    render();
  });
  $("#materialTypeFilter")?.addEventListener("change", (event) => {
    state.materialType = event.target.value;
    state.materialPage = 1;
    render();
  });
  $("#materialArchiveTypeFilter")?.addEventListener("change", (event) => {
    state.materialArchiveType = event.target.value;
    state.materialPage = 1;
    render();
  });
  $("#materialFilter")?.addEventListener("input", (event) => {
    state.materialFilter = event.target.value;
    state.materialPage = 1;
    render();
    $("#materialFilter")?.focus();
  });
  $("#reviewRequirementFilter")?.addEventListener("change", (event) => {
    state.reviewRequirementId = event.target.value;
    state.reviewPage = 1;
    render();
  });
  $("#reviewFilter")?.addEventListener("input", (event) => {
    state.reviewFilter = event.target.value;
    state.reviewPage = 1;
    render();
    $("#reviewFilter")?.focus();
  });
  document.querySelectorAll("[data-page-scope]").forEach((button) => {
    button.addEventListener("click", () => {
      const page = Number(button.dataset.pageNumber);
      if (button.dataset.pageScope === "material") state.materialPage = page;
      if (button.dataset.pageScope === "review") state.reviewPage = page;
      render();
    });
  });
  $("#reportRequirementFilter")?.addEventListener("change", (event) => {
    $("#reportRequirementExport").href = `/api/evidence.csv?planVersionId=${encodeURIComponent(state.selectedPlanId)}&requirementCode=${encodeURIComponent(event.target.value)}&cohortYear=${encodeURIComponent(state.selectedCohortYear)}`;
  });
  $("#evidenceUploadForm")?.addEventListener("submit", submitEvidenceUpload);
  document.querySelectorAll("[data-open-folder-path]").forEach((button) => {
    button.addEventListener("click", () => openWorkspaceFolder(button));
  });
}

load().catch((error) => {
  $("#content").innerHTML = `<section class="empty-state"><h2>系统加载失败</h2><p>${escapeHtml(error.message)}</p></section>`;
});
