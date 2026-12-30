/* 테스트용 D1 호환 shim — Node 22+ 내장 node:sqlite 로 실제 SQLite 위에서 Cloudflare D1 API 를 흉내 냅니다.
 * (배포에는 쓰이지 않고, tests/run.mjs · tests/dev-server.mjs 에서만 사용) */
import { DatabaseSync } from 'node:sqlite';

class D1Statement {
  constructor(db, sql, args) {
    this.db = db;
    this.sql = sql;
    this.args = args || [];
  }
  bind(...args) {
    return new D1Statement(this.db, this.sql, args);
  }
  _isSelect() {
    return /^\s*(SELECT|WITH|PRAGMA)\b/i.test(this.sql);
  }
  async run() {
    const st = this.db.raw.prepare(this.sql);
    const r = st.run(...this.args);
    return {
      success: true,
      results: [],
      meta: { changes: Number(r.changes || 0), last_row_id: Number(r.lastInsertRowid || 0), duration: 0 }
    };
  }
  async all() {
    const st = this.db.raw.prepare(this.sql);
    const rows = st.all(...this.args).map((r) => ({ ...r }));
    return { success: true, results: rows, meta: { changes: 0, duration: 0 } };
  }
  async first(col) {
    const st = this.db.raw.prepare(this.sql);
    const r = st.get(...this.args);
    if (!r) return null;
    return col ? r[col] : { ...r };
  }
  async raw() {
    const st = this.db.raw.prepare(this.sql);
    return st.all(...this.args);
  }
}

export class D1Shim {
  constructor(path) {
    this.raw = new DatabaseSync(path || ':memory:');
    this.raw.exec('PRAGMA foreign_keys = ON');
  }
  prepare(sql) {
    return new D1Statement(this, sql, []);
  }
  async batch(stmts) {
    this.raw.exec('BEGIN IMMEDIATE');
    try {
      const out = [];
      for (const st of stmts) {
        out.push(st._isSelect() ? await st.all() : await st.run());
      }
      this.raw.exec('COMMIT');
      return out;
    } catch (e) {
      try { this.raw.exec('ROLLBACK'); } catch (e2) { /* ignore */ }
      throw e;
    }
  }
  async exec(sql) {
    this.raw.exec(sql);
    return { count: 1, duration: 0 };
  }
  close() {
    this.raw.close();
  }
}
