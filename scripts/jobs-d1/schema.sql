-- 작업(jobs) D1 스키마 (2026-12-22) — functions/_shared/jobs-d1.js 가 사용
-- 적용: npx wrangler d1 execute work-jobs --remote --file scripts/jobs-d1/schema.sql
-- 여러 번 실행해도 안전 (IF NOT EXISTS / INSERT OR IGNORE)

-- 작업 한 건 = 한 줄. data 는 작업 JSON 그대로, mtime 은 updatedAt(없으면 lastEditedAt→createdAt)의 epoch ms
CREATE TABLE IF NOT EXISTS jobs (
  id       TEXT PRIMARY KEY,
  data     TEXT NOT NULL,
  mtime    INTEGER NOT NULL DEFAULT 0,
  version  INTEGER NOT NULL DEFAULT 1,   -- 줄이 바뀔 때마다 +1 (1 = 새로 들어온 줄)
  saved_at INTEGER NOT NULL DEFAULT 0    -- 서버가 마지막으로 저장한 시각 (epoch ms)
);

-- 삭제 기록 (예전 KV 키 deleted_jobs / deleted_threads / deleted_thread_children 와 같은 내용)
--   data = 예전 KV 배열의 항목 JSON 그대로 → GET 응답 모양 동일
CREATE TABLE IF NOT EXISTS deleted_jobs (
  id         TEXT PRIMARY KEY,
  deleted_at TEXT NOT NULL DEFAULT '',
  data       TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS deleted_threads (
  thread_id  TEXT PRIMARY KEY,
  deleted_at TEXT NOT NULL DEFAULT '',
  data       TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS deleted_thread_children (
  thread_id  TEXT PRIMARY KEY,
  deleted_at TEXT NOT NULL DEFAULT '',
  data       TEXT NOT NULL
);

-- version: 작업·삭제기록이 바뀔 때마다 +1 → GET 의 ETag (변경 없으면 304)
-- count:   작업 줄 수 (POST 응답의 count)
-- updated: 마지막으로 작업이 바뀐 시각 ISO (GET 응답의 updatedAt)
CREATE TABLE IF NOT EXISTS jobs_meta (
  k TEXT PRIMARY KEY,
  v INTEGER NOT NULL DEFAULT 0,
  s TEXT
);
INSERT OR IGNORE INTO jobs_meta (k, v, s) VALUES ('version', 0, NULL), ('count', 0, NULL), ('updated', 0, NULL);

CREATE TRIGGER IF NOT EXISTS jobs_ai AFTER INSERT ON jobs BEGIN
  UPDATE jobs_meta SET v = v + 1 WHERE k IN ('version', 'count');
  UPDATE jobs_meta SET s = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE k = 'updated';
END;
CREATE TRIGGER IF NOT EXISTS jobs_au AFTER UPDATE ON jobs BEGIN
  UPDATE jobs_meta SET v = v + 1 WHERE k = 'version';
  UPDATE jobs_meta SET s = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE k = 'updated';
END;
CREATE TRIGGER IF NOT EXISTS jobs_ad AFTER DELETE ON jobs BEGIN
  UPDATE jobs_meta SET v = v + 1 WHERE k = 'version';
  UPDATE jobs_meta SET v = v - 1 WHERE k = 'count';
  UPDATE jobs_meta SET s = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE k = 'updated';
END;
CREATE TRIGGER IF NOT EXISTS deleted_jobs_ai AFTER INSERT ON deleted_jobs BEGIN
  UPDATE jobs_meta SET v = v + 1 WHERE k = 'version';
END;
CREATE TRIGGER IF NOT EXISTS deleted_jobs_ad AFTER DELETE ON deleted_jobs BEGIN
  UPDATE jobs_meta SET v = v + 1 WHERE k = 'version';
END;
CREATE TRIGGER IF NOT EXISTS deleted_threads_ai AFTER INSERT ON deleted_threads BEGIN
  UPDATE jobs_meta SET v = v + 1 WHERE k = 'version';
END;
CREATE TRIGGER IF NOT EXISTS deleted_thread_children_ai AFTER INSERT ON deleted_thread_children BEGIN
  UPDATE jobs_meta SET v = v + 1 WHERE k = 'version';
END;
