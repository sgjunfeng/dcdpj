
-- 学院级专业认证达成评价与持续改进平台 数据库表结构初稿
-- 说明：字段类型以 PostgreSQL 为例，可按 MySQL 调整。

CREATE TABLE school (
  school_id BIGSERIAL PRIMARY KEY,
  school_code VARCHAR(50) UNIQUE NOT NULL,
  school_name VARCHAR(200) NOT NULL,
  status VARCHAR(20) DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE college (
  college_id BIGSERIAL PRIMARY KEY,
  school_id BIGINT NOT NULL REFERENCES school(school_id),
  college_code VARCHAR(50) NOT NULL,
  college_name VARCHAR(200) NOT NULL,
  dean_name VARCHAR(100),
  status VARCHAR(20) DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(school_id, college_code)
);

CREATE TABLE major (
  major_id BIGSERIAL PRIMARY KEY,
  college_id BIGINT NOT NULL REFERENCES college(college_id),
  major_code VARCHAR(50) NOT NULL,
  major_name VARCHAR(200) NOT NULL,
  accreditation_type VARCHAR(80) NOT NULL,
  major_leader_id BIGINT,
  current_plan_version_id BIGINT,
  accreditation_status VARCHAR(50),
  status VARCHAR(20) DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(college_id, major_code)
);

CREATE TABLE accreditation_standard_template (
  standard_id BIGSERIAL PRIMARY KEY,
  school_id BIGINT REFERENCES school(school_id),
  accreditation_type VARCHAR(80) NOT NULL,
  standard_name VARCHAR(200) NOT NULL,
  standard_version VARCHAR(50),
  standard_source VARCHAR(200),
  status VARCHAR(20) DEFAULT 'published',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE training_plan_version (
  plan_version_id BIGSERIAL PRIMARY KEY,
  major_id BIGINT NOT NULL REFERENCES major(major_id),
  standard_id BIGINT REFERENCES accreditation_standard_template(standard_id),
  version_name VARCHAR(100) NOT NULL,
  version_no VARCHAR(50),
  effective_start_grade INT NOT NULL,
  effective_end_grade INT,
  total_credits NUMERIC(5,2),
  revision_reason TEXT,
  status VARCHAR(30) NOT NULL DEFAULT 'draft',
  copied_from_plan_id BIGINT REFERENCES training_plan_version(plan_version_id),
  published_at TIMESTAMP,
  frozen_at TIMESTAMP,
  created_by BIGINT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(major_id, version_name)
);

CREATE TABLE cohort (
  cohort_id BIGSERIAL PRIMARY KEY,
  major_id BIGINT NOT NULL REFERENCES major(major_id),
  plan_version_id BIGINT NOT NULL REFERENCES training_plan_version(plan_version_id),
  grade_year INT NOT NULL,
  graduation_year INT,
  cohort_name VARCHAR(100),
  status VARCHAR(20) DEFAULT 'active',
  UNIQUE(major_id, grade_year)
);

CREATE TABLE student (
  student_id BIGSERIAL PRIMARY KEY,
  cohort_id BIGINT NOT NULL REFERENCES cohort(cohort_id),
  plan_version_id BIGINT NOT NULL REFERENCES training_plan_version(plan_version_id),
  student_no VARCHAR(50) UNIQUE NOT NULL,
  student_name VARCHAR(100) NOT NULL,
  enrollment_status VARCHAR(30) DEFAULT 'normal',
  current_status VARCHAR(30) DEFAULT 'active'
);

CREATE TABLE graduation_requirement (
  requirement_id BIGSERIAL PRIMARY KEY,
  plan_version_id BIGINT NOT NULL REFERENCES training_plan_version(plan_version_id),
  requirement_code VARCHAR(20) NOT NULL,
  requirement_name VARCHAR(200) NOT NULL,
  requirement_desc TEXT NOT NULL,
  weight NUMERIC(6,4) DEFAULT 1.0,
  threshold NUMERIC(6,4) DEFAULT 0.70,
  display_order INT DEFAULT 0,
  UNIQUE(plan_version_id, requirement_code)
);

CREATE TABLE indicator_point (
  indicator_id BIGSERIAL PRIMARY KEY,
  requirement_id BIGINT NOT NULL REFERENCES graduation_requirement(requirement_id),
  indicator_code VARCHAR(20) NOT NULL,
  indicator_desc TEXT NOT NULL,
  measurable_desc TEXT,
  threshold NUMERIC(6,4) DEFAULT 0.70,
  weight NUMERIC(6,4) DEFAULT 1.0,
  display_order INT DEFAULT 0,
  UNIQUE(requirement_id, indicator_code)
);

CREATE TABLE course_catalog (
  course_id BIGSERIAL PRIMARY KEY,
  college_id BIGINT REFERENCES college(college_id),
  course_code VARCHAR(50) NOT NULL,
  course_name VARCHAR(200) NOT NULL,
  credit NUMERIC(5,2),
  total_hours INT,
  course_type VARCHAR(50),
  status VARCHAR(20) DEFAULT 'active',
  UNIQUE(course_code)
);

CREATE TABLE course_syllabus_version (
  syllabus_version_id BIGSERIAL PRIMARY KEY,
  course_id BIGINT NOT NULL REFERENCES course_catalog(course_id),
  plan_version_id BIGINT NOT NULL REFERENCES training_plan_version(plan_version_id),
  syllabus_version_name VARCHAR(100) NOT NULL,
  status VARCHAR(30) DEFAULT 'draft',
  approved_at TIMESTAMP,
  UNIQUE(course_id, plan_version_id, syllabus_version_name)
);

CREATE TABLE course_objective (
  objective_id BIGSERIAL PRIMARY KEY,
  syllabus_version_id BIGINT NOT NULL REFERENCES course_syllabus_version(syllabus_version_id),
  objective_code VARCHAR(20) NOT NULL,
  objective_desc TEXT NOT NULL,
  threshold NUMERIC(6,4) DEFAULT 0.70,
  weight NUMERIC(6,4) DEFAULT 1.0,
  UNIQUE(syllabus_version_id, objective_code)
);

CREATE TABLE support_matrix (
  matrix_id BIGSERIAL PRIMARY KEY,
  plan_version_id BIGINT NOT NULL REFERENCES training_plan_version(plan_version_id),
  objective_id BIGINT NOT NULL REFERENCES course_objective(objective_id),
  indicator_id BIGINT NOT NULL REFERENCES indicator_point(indicator_id),
  support_level VARCHAR(10) NOT NULL, -- H/M/L or 3/2/1
  support_weight NUMERIC(6,4) NOT NULL,
  evidence_rule TEXT,
  UNIQUE(plan_version_id, objective_id, indicator_id)
);

CREATE TABLE teaching_task (
  teaching_task_id BIGSERIAL PRIMARY KEY,
  semester VARCHAR(30) NOT NULL,
  course_id BIGINT NOT NULL REFERENCES course_catalog(course_id),
  syllabus_version_id BIGINT NOT NULL REFERENCES course_syllabus_version(syllabus_version_id),
  teacher_id BIGINT,
  cohort_id BIGINT REFERENCES cohort(cohort_id),
  plan_version_id BIGINT NOT NULL REFERENCES training_plan_version(plan_version_id),
  class_name VARCHAR(200),
  status VARCHAR(30) DEFAULT 'open'
);

CREATE TABLE assessment_item (
  item_id BIGSERIAL PRIMARY KEY,
  teaching_task_id BIGINT NOT NULL REFERENCES teaching_task(teaching_task_id),
  objective_id BIGINT NOT NULL REFERENCES course_objective(objective_id),
  item_name VARCHAR(200) NOT NULL,
  item_type VARCHAR(50),
  full_score NUMERIC(8,2) NOT NULL,
  item_weight NUMERIC(6,4) NOT NULL,
  evidence_required BOOLEAN DEFAULT TRUE
);

CREATE TABLE student_score (
  score_id BIGSERIAL PRIMARY KEY,
  item_id BIGINT NOT NULL REFERENCES assessment_item(item_id),
  student_id BIGINT NOT NULL REFERENCES student(student_id),
  score NUMERIC(8,2),
  score_status VARCHAR(30) DEFAULT 'valid',
  UNIQUE(item_id, student_id)
);

CREATE TABLE attainment_snapshot (
  snapshot_id BIGSERIAL PRIMARY KEY,
  college_id BIGINT NOT NULL REFERENCES college(college_id),
  major_id BIGINT NOT NULL REFERENCES major(major_id),
  plan_version_id BIGINT NOT NULL REFERENCES training_plan_version(plan_version_id),
  cohort_id BIGINT REFERENCES cohort(cohort_id),
  snapshot_name VARCHAR(200),
  calculation_version VARCHAR(50),
  status VARCHAR(30) DEFAULT 'draft',
  created_by BIGINT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  approved_at TIMESTAMP
);

CREATE TABLE attainment_result (
  result_id BIGSERIAL PRIMARY KEY,
  snapshot_id BIGINT NOT NULL REFERENCES attainment_snapshot(snapshot_id),
  object_type VARCHAR(50) NOT NULL, -- course_objective / indicator / requirement
  object_id BIGINT NOT NULL,
  plan_version_id BIGINT NOT NULL REFERENCES training_plan_version(plan_version_id),
  cohort_id BIGINT REFERENCES cohort(cohort_id),
  attainment_value NUMERIC(8,4) NOT NULL,
  threshold NUMERIC(8,4) NOT NULL,
  result_status VARCHAR(30) NOT NULL,
  min_child_value NUMERIC(8,4),
  source_detail JSONB
);

CREATE TABLE evidence_file (
  evidence_id BIGSERIAL PRIMARY KEY,
  college_id BIGINT NOT NULL REFERENCES college(college_id),
  major_id BIGINT REFERENCES major(major_id),
  plan_version_id BIGINT REFERENCES training_plan_version(plan_version_id),
  related_type VARCHAR(50) NOT NULL,
  related_id BIGINT NOT NULL,
  file_name VARCHAR(300) NOT NULL,
  file_path VARCHAR(500) NOT NULL,
  file_hash VARCHAR(128),
  version_no INT DEFAULT 1,
  archive_status VARCHAR(30) DEFAULT 'active',
  uploaded_by BIGINT,
  uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE improvement_task (
  task_id BIGSERIAL PRIMARY KEY,
  college_id BIGINT NOT NULL REFERENCES college(college_id),
  major_id BIGINT NOT NULL REFERENCES major(major_id),
  plan_version_id BIGINT NOT NULL REFERENCES training_plan_version(plan_version_id),
  source_result_id BIGINT REFERENCES attainment_result(result_id),
  indicator_id BIGINT REFERENCES indicator_point(indicator_id),
  problem_desc TEXT NOT NULL,
  cause_analysis TEXT,
  improvement_measure TEXT,
  owner_id BIGINT,
  due_date DATE,
  verification_method TEXT,
  verification_result TEXT,
  closure_status VARCHAR(30) DEFAULT 'todo',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE report_archive (
  report_id BIGSERIAL PRIMARY KEY,
  college_id BIGINT NOT NULL REFERENCES college(college_id),
  major_id BIGINT REFERENCES major(major_id),
  plan_version_id BIGINT REFERENCES training_plan_version(plan_version_id),
  cohort_id BIGINT REFERENCES cohort(cohort_id),
  report_type VARCHAR(80) NOT NULL,
  report_name VARCHAR(300) NOT NULL,
  evidence_id BIGINT REFERENCES evidence_file(evidence_id),
  snapshot_id BIGINT REFERENCES attainment_snapshot(snapshot_id),
  archived_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  archived_by BIGINT
);

CREATE TABLE college_export_snapshot (
  export_id BIGSERIAL PRIMARY KEY,
  college_id BIGINT NOT NULL REFERENCES college(college_id),
  major_id BIGINT REFERENCES major(major_id),
  plan_version_id BIGINT REFERENCES training_plan_version(plan_version_id),
  cohort_id BIGINT REFERENCES cohort(cohort_id),
  export_type VARCHAR(80) NOT NULL,
  payload JSONB NOT NULL,
  data_hash VARCHAR(128),
  pushed_to_school BOOLEAN DEFAULT FALSE,
  pushed_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 关键索引
CREATE INDEX idx_major_college ON major(college_id, status);
CREATE INDEX idx_plan_major_status ON training_plan_version(major_id, status);
CREATE INDEX idx_cohort_plan ON cohort(plan_version_id, grade_year);
CREATE INDEX idx_student_plan ON student(plan_version_id, cohort_id);
CREATE INDEX idx_requirement_plan ON graduation_requirement(plan_version_id);
CREATE INDEX idx_indicator_requirement ON indicator_point(requirement_id);
CREATE INDEX idx_syllabus_plan ON course_syllabus_version(plan_version_id, course_id);
CREATE INDEX idx_matrix_plan_indicator ON support_matrix(plan_version_id, indicator_id);
CREATE INDEX idx_teaching_task_plan ON teaching_task(plan_version_id, semester);
CREATE INDEX idx_score_item_student ON student_score(item_id, student_id);
CREATE INDEX idx_result_object ON attainment_result(object_type, object_id, plan_version_id, cohort_id);
CREATE INDEX idx_evidence_related ON evidence_file(related_type, related_id);
CREATE INDEX idx_improvement_status ON improvement_task(college_id, major_id, closure_status);
CREATE INDEX idx_export_college ON college_export_snapshot(college_id, export_type, pushed_to_school);
