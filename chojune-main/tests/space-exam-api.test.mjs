import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import ts from "typescript";

const load = createRequire(import.meta.url);
function compile(file, imports) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const compiledModule = { exports: {} };
  new Function("exports", "module", "require", compiled)(compiledModule.exports, compiledModule, imports);
  return compiledModule.exports;
}
const exam = compile("../lib/space-exam.ts", load);
const stages = compile("../lib/space-exam-stages.ts", () => exam);
const schema = compile("../lib/space-exam-schema.ts", load);
const pages = compile("../lib/space-exam-pages.ts", load);

class MemoryQuery {
  constructor(rows) { this.rows = rows; this.filters = []; this.mode = "read"; this.orders = []; this.from = 0; this.to = Infinity; }
  select() { return this; }
  eq(key, value) { this.filters.push(row => row[key] === value || String(row[key]) === value); return this; }
  is(key, value) { this.filters.push(row => row[key] === value); return this; }
  not(key, operator, value) { assert.equal(operator, "is"); this.filters.push(row => row[key] !== value); return this; }
  or() { this.filters.push(row => row.selection_completed_at !== null || row.leader_completed_at !== null); return this; }
  order(key, { ascending }) { this.orders.push({ key, ascending }); return this; }
  limit(count) { this.to = count - 1; return this; }
  range(from, to) { this.from = from; this.to = to; return this; }
  insert(values) { this.mode = "insert"; this.values = values; return this; }
  update(values) { this.mode = "update"; this.values = values; return this; }
  execute() {
    if (this.mode === "insert") {
      // Simulate the DB clock being ahead: the API must explicitly set its start.
      const row = { id: String(this.rows.length + 1), created_at: new Date(Date.now() + 5000).toISOString(), elapsed_tm: null,
        selection_completed_at: null, leader_completed_at: null, ...this.values };
      this.rows.push(row);
      return { data: [{ ...row }], error: null };
    }
    let matches = this.rows.filter(row => this.filters.every(filter => filter(row)));
    if (this.mode === "update") matches.forEach(row => Object.assign(row, this.values));
    const count = matches.length;
    matches.sort((a, b) => {
      for (const { key, ascending } of this.orders) {
        const compared = String(a[key]).localeCompare(String(b[key]), "en", { numeric: true });
        if (compared) return ascending ? compared : -compared;
      }
      return 0;
    });
    // Deliberately cap reads below the requested page size, like PostgREST can.
    matches = matches.slice(this.from, Math.min(this.to + 1, this.from + 137));
    return { data: matches.map(row => ({ ...row })), error: null, count };
  }
  async single() { const result = this.execute(); return { data: result.data[0] ?? null, error: result.error }; }
  async maybeSingle() { return this.single(); }
  then(resolve, reject) { return Promise.resolve(this.execute()).then(resolve, reject); }
}

test("API: server validates both stages, preserves first pass, prevents replay reordering and rejects late completion", async () => {
  const rows = [];
  const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const oldKey = process.env.SUPABASE_SECRET_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://unit-test.invalid";
  process.env.SUPABASE_SECRET_KEY = "unit-test-only";
  try {
    const imports = name => {
      if (name === "@supabase/supabase-js") return { createClient: () => ({ from: () => new MemoryQuery(rows) }) };
      if (name === "@/lib/space-exam") return exam;
      if (name === "@/lib/space-exam-stages") return stages;
      if (name === "@/lib/space-exam-schema") return schema;
      if (name === "@/lib/space-exam-pages") return pages;
      return load(name);
    };
    const api = compile("../app/api/astronaut-selection/runs/route.ts", imports);
    const request = (body, method = "PATCH") => new Request("http://unit.test/api/astronaut-selection/runs", {
      method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const created = await api.POST(request({ teamName: "단계 테스트" }, "POST"));
    assert.equal(created.status, 201);
    const { runToken } = await created.json();
    const base = { runToken, status: "playing", hintCount: 0, answerCount: 0 };
    const early = await api.PATCH(request({ ...base, status: "timeout" }));
    const earlyData = await early.json();
    assert.equal(earlyData.run.status, "playing");
    assert.equal(typeof earlyData.serverNow, "number");
    const racing = await Promise.all([2, 1].map(hintCount => api.PATCH(request({ ...base, hintCount }))));
    assert.ok(racing.every(response => response.status === 200));
    assert.equal(rows[0].hint_count, 2, "a delayed lower counter must not overwrite the larger one");
    const manyHints = await api.PATCH(request({ ...base, hintCount: 101 }));
    assert.equal(manyHints.status, 200, "multi-step hint usage must not fail at the previous 100-hint cap");
    assert.equal(rows[0].hint_count, 101);
    assert.equal((await api.PATCH(request({ ...base, hintCount: 10001 }))).status, 400);
    assert.equal((await api.PATCH(request({ ...base, stage: "leader", code: "UNITY" }))).status, 400);
    assert.equal((await api.PATCH(request({ ...base, status: "completed" }))).status, 400);
    assert.equal((await api.PATCH(request({ ...base, stage: "selection", code: "WRONG" }))).status, 400);
    const passed = await api.PATCH(request({ ...base, stage: "selection", code: " eden " }));
    assert.equal(passed.status, 200);
    const first = (await passed.json()).run;
    assert.equal(first.status, "playing");
    assert.ok(first.selection_completed_at);
    assert.ok(Date.parse(first.selection_completed_at) >= Date.parse(first.created_at));
    assert.equal(first.leader_completed_at, null);
    const replay = await api.PATCH(request({ ...base, stage: "selection", code: "EDEN" }));
    assert.equal((await replay.json()).run.selection_completed_at, first.selection_completed_at);
    const leader = await api.PATCH(request({ ...base, stage: "leader", code: " unity " }));
    const finished = (await leader.json()).run;
    assert.equal(finished.status, "completed");
    assert.ok(finished.leader_completed_at);
    assert.equal(finished.selection_completed_at, first.selection_completed_at);
    const board = await (await api.GET(new Request("http://unit.test/api/astronaut-selection/runs"))).json();
    assert.equal(board.selectionRuns.length, 1);
    assert.equal(board.leaderRuns.length, 1);
    const restore = await api.GET(new Request("http://unit.test/api/astronaut-selection/runs", { headers: { Authorization: `Bearer ${runToken}` } }));
    assert.equal((await restore.json()).run.leader_completed_at, finished.leader_completed_at);

    const secondResponse = await api.POST(request({ teamName: "시간초과 테스트" }, "POST"));
    const { runToken: secondToken } = await secondResponse.json();
    const secondBase = { ...base, runToken: secondToken };
    const secondPass = await api.PATCH(request({ ...secondBase, stage: "selection", code: "EDEN" }));
    const secondTime = (await secondPass.json()).run.selection_completed_at;
    rows[1].created_at = new Date(Date.now() - 1800001).toISOString();
    const expired = await api.PATCH(request({ ...secondBase, stage: "leader", code: "UNITY" }));
    const expiredRun = (await expired.json()).run;
    assert.equal(expiredRun.status, "timeout");
    assert.equal(expiredRun.selection_completed_at, secondTime);
    assert.equal(expiredRun.leader_completed_at, null);
    assert.equal(Date.parse(expiredRun.elapsed_tm) - Date.parse(expiredRun.created_at), 1800000);

    const start = Date.now() - 100000;
    for (let i = 0; i < 1200; i++) rows.push({
      id: String(i + 3), team_name: `page-${i}`, project: "우주비행사 선발시험", status: "playing",
      created_at: new Date(start).toISOString(), selection_completed_at: new Date(start + (i === 1199 ? 0 : 50000)).toISOString(),
      leader_completed_at: null, elapsed_tm: null, hint_count: 0, answer_count: 0,
    });
    const fullBoard = await (await api.GET(new Request("http://unit.test/api/astronaut-selection/runs"))).json();
    assert.equal(fullBoard.selectionRuns[0].id, "1202", "fastest team beyond the first page must rank first");
    assert.equal(fullBoard.selectionRuns.length, 1201);
    const admin = compile("../app/api/astronaut-selection/admin/runs/route.ts", imports);
    const beforeAuth = rows.length;
    assert.equal((await admin.POST(new Request("http://unit.test/admin", { method: "POST" }))).status, 401);
    assert.equal((await admin.POST(new Request("http://unit.test/admin", { method: "POST", headers: { Authorization: "Bearer invalid" } }))).status, 401);
    const verified = await admin.POST(new Request("http://unit.test/admin", { method: "POST", headers: { Authorization: "Bearer 7979" } }));
    assert.equal(verified.status, 200);
    assert.equal((await verified.json()).authorized, true);
    assert.equal(rows.length, beforeAuth, "password verification must not create game records");
    const adminResponse = await admin.GET(new Request("http://unit.test/admin", { headers: { Authorization: "Bearer 7979" } }));
    assert.equal((await adminResponse.json()).runs.length, 1202, "admin must include all teams, not only the latest 500");
  } finally {
    if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl;
    if (oldKey === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = oldKey;
  }
});

test("page reader continues through a smaller DB cap and propagates failures", async () => {
  const data = Array.from({ length: 1100 }, (_, index) => index);
  const calls = [];
  const result = await pages.readAllExamPages(async (from, to) => {
    calls.push(from);
    return { data: data.slice(from, Math.min(to + 1, from + 100)), error: null, count: data.length };
  });
  assert.equal(result.data.length, 1100);
  assert.equal(calls.length, 11);
  assert.equal(calls.at(-1), 1000);
  const failed = await pages.readAllExamPages(async () => ({ data: null, error: { message: "offline" } }));
  assert.equal(failed.error.message, "offline");
  assert.equal(failed.data, null);
});
