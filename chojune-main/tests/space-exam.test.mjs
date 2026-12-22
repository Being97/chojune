import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("../lib/space-exam.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const compiledModule = { exports: {} };
new Function("exports", "module", compiled)(compiledModule.exports, compiledModule);
const { EXAM_DURATION_SECONDS, getRemainingSeconds, getSessionRemainingSeconds, getServerClockOffset, readSessions, formatTime } = compiledModule.exports;

const stageSource = readFileSync(new URL("../lib/space-exam-stages.ts", import.meta.url), "utf8");
const stageCompiled = ts.transpileModule(stageSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const stageModule = { exports: {} };
new Function("exports", "module", "require", stageCompiled)(stageModule.exports, stageModule, () => compiledModule.exports);
const { getStageRanking, validateStageSubmission } = stageModule.exports;
const origin = Date.parse("2026-12-19T00:00:00Z");
const iso = (seconds) => new Date(origin + seconds * 1000).toISOString();
function stageRun(id, selection, leader = null, extra = {}) {
  return { id, team_name: `team-${id}`, created_at: iso(0), hint_count: 0, answer_count: 0,
    selection_completed_at: selection === null ? null : iso(selection),
    leader_completed_at: leader === null ? null : iso(leader), ...extra };
}

test("starts at 30:00 and does not exceed 30 minutes with a future start", () => {
  assert.equal(EXAM_DURATION_SECONDS, 1800);
  assert.equal(formatTime(getRemainingSeconds(10000, 10000)), "30:00");
  assert.equal(getRemainingSeconds(10000, 9000), 1800);
});

test("displays the ceiling of remaining seconds without ending early", () => {
  assert.equal(getRemainingSeconds(0, 1), 1800);
  assert.equal(getRemainingSeconds(0, 1000), 1799);
  assert.equal(formatTime(getRemainingSeconds(0, 1799999)), "00:01");
});

test("expires at exactly 30 minutes, including after a suspended tab", () => {
  assert.equal(getRemainingSeconds(0, 1800000), 0);
  assert.equal(getRemainingSeconds(0, 1800001), 0);
  assert.equal(getRemainingSeconds(0, 7200000), 0);
});

test("invalid start dates cannot produce a NaN timer", () => {
  assert.equal(getRemainingSeconds(Number.NaN, 0), 0);
  assert.equal(getRemainingSeconds(Number.POSITIVE_INFINITY, 0), 0);
});

test("device clocks ahead or behind the server produce the same remaining time", () => {
  for (const deviceNow of [1000, 601000, -599000]) {
    const offset = getServerClockOffset(1000, deviceNow);
    assert.equal(getSessionRemainingSeconds({ startedAt: 0, serverClockOffsetMs: offset }, deviceNow), 1799);
  }
  assert.equal(getServerClockOffset(undefined, 1000), 0);
  assert.equal(formatTime(Number.NaN), "00:00");
  assert.equal(formatTime(9.99), "00:09");
});

test("corrupted local storage does not crash restoring sessions", () => {
  const before = globalThis.window;
  try {
    for (const value of ["{}", "null", "not-json", '[{"id":"broken"}]']) {
      globalThis.window = { localStorage: { getItem: () => value } };
      assert.deepEqual(readSessions(), []);
    }
  } finally {
    if (before === undefined) delete globalThis.window;
    else globalThis.window = before;
  }
});

test("selection accepts EDEN with whitespace and case normalization", () => {
  assert.equal(validateStageSubmission("selection", " eden ", null), null);
  assert.ok(validateStageSubmission("selection", "UNITY", null));
  assert.ok(validateStageSubmission("unknown", "EDEN", null));
});

test("leader requires selection first and checks its own code", () => {
  assert.ok(validateStageSubmission("leader", "UNITY", null));
  assert.equal(validateStageSubmission("leader", " unity ", iso(10)), null);
  assert.ok(validateStageSubmission("leader", "EDEN", iso(10)));
});

test("boards prefer fewer answers, then fewer hints, then faster elapsed time", () => {
  const rows = [stageRun("1", 300, 500),
    stageRun("2", 100, 300, { hint_count: 9 }),
    stageRun("3", 50, 250, { answer_count: 1 })];
  assert.deepEqual(getStageRanking(rows, "selection").map(row => row.id), ["1", "2", "3"]);
  assert.deepEqual(getStageRanking(rows, "leader").map(row => row.id), ["1", "2", "3"]);
  const laterStarter = stageRun("4", 400, null, { created_at: iso(350) });
  assert.deepEqual(getStageRanking([...rows, laterStarter], "selection").map(row => row.id), ["4", "1", "2", "3"]);
});

test("later entrant test3 with 9 seconds outranks test2 with 24:16", () => {
  const rows = [stageRun("2", 1456, null, { team_name: "test2", hint_count: 1 }),
    stageRun("3", 1509, null, { team_name: "test3", created_at: iso(1500) })];
  assert.deepEqual(getStageRanking(rows, "selection").map(row => row.teamName), ["test3", "test2"]);
});

test("equal displayed seconds use exact elapsed milliseconds in both boards", () => {
  const rows = [stageRun("1", 9.9, 10.9),
    stageRun("2", 109.1, 110.1, { created_at: iso(100) })];
  assert.deepEqual(getStageRanking(rows, "selection").map(row => row.id), ["2", "1"]);
  assert.deepEqual(getStageRanking(rows, "leader").map(row => row.id), ["2", "1"]);
});

test("equal durations prefer fewer answers, then fewer hints, in both boards", () => {
  const rows = [stageRun("1", 100, 200, { answer_count: 1, hint_count: 0 }),
    stageRun("2", 100, 200, { answer_count: 0, hint_count: 2 }),
    stageRun("3", 100, 200, { answer_count: 0, hint_count: 1 })];
  assert.deepEqual(getStageRanking(rows, "selection").map(row => row.id), ["3", "2", "1"]);
  assert.deepEqual(getStageRanking(rows, "leader").map(row => row.id), ["3", "2", "1"]);
});

test("selection remains ranked after timeout and never fabricates a leader pass", () => {
  const rows = [stageRun("1", 120, null, { status: "timeout" }), stageRun("2", null, null, { status: "completed", completed_at: iso(100) })];
  assert.deepEqual(getStageRanking(rows, "selection").map(row => row.id), ["1"]);
  assert.deepEqual(getStageRanking(rows, "leader"), []);
});

test("invalid and out-of-deadline stage times are excluded", () => {
  const rows = [stageRun("1", 1800, 1801), stageRun("2", -1, 100), stageRun("3", 100, 50),
    stageRun("4", null, 100), stageRun("5", 1799, 1799.9)];
  assert.deepEqual(getStageRanking(rows, "leader").map(row => row.id), ["5"]);
});

test("equal pass timestamps use stable numeric run IDs", () => {
  assert.deepEqual(getStageRanking([stageRun("10", 100), stageRun("2", 100)], "selection").map(row => row.id), ["2", "10"]);
});
