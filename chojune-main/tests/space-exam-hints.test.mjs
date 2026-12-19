import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import ts from "typescript";

const load = createRequire(import.meta.url);
function compile(file, imports = load) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const compiledModule = { exports: {} };
  new Function("exports", "module", "require", code)(compiledModule.exports, compiledModule, imports);
  return compiledModule.exports;
}
const hints = compile("../lib/space-exam-hints.ts");

test("single hints and empty content remain compatible", () => {
  assert.deepEqual(hints.splitHintSteps("  한 개의 힌트  "), ["한 개의 힌트"]);
  assert.deepEqual(hints.splitHintSteps(" \r\n "), []);
});

test("standalone slash lines split steps with CRLF, spaces and blank sections", () => {
  assert.deepEqual(hints.splitHintSteps("/\r\n첫 번째\r\n / \r\n\r\n /\r\n두 번째\r\n/"), ["첫 번째", "두 번째"]);
  assert.deepEqual(hints.splitHintSteps("첫 번째\n/\n두 번째\n/\n세 번째"), ["첫 번째", "두 번째", "세 번째"]);
});

test("URLs, fractions and inline slashes are not separators", () => {
  const content = "https://example.com/a/b\n앞/뒤와 1/2를 확인하세요.";
  assert.deepEqual(hints.splitHintSteps(content), [content]);
});

test("first hint reuses legacy usage keys, later hints have distinct keys", () => {
  assert.equal(hints.hintUsageKey("0003", 1), "0003");
  assert.equal(hints.hintUsageKey("0003", 2), "0003#2");
  assert.equal(hints.openedHintCount(["0003", "0003#2", "other"], "0003"), 2);
  assert.equal(hints.openedHintCount(["0003#2"], "0003"), 0);
});

test("API returns only the requested step, keeps answers separate, validates numbers and handles empty hints", async () => {
  const old = process.env.NOTION_API_KEY;
  process.env.NOTION_API_KEY = "unit-test-only";
  try {
    let content = "힌트 하나\n/\n힌트 둘\n/\n힌트 셋";
    let found = true;
    let calls = 0;
    const api = compile("../app/api/notion/astronaut-hints/route.ts", name => {
      if (name === "@/lib/space-exam-hints") return hints;
      if (name === "@/lib/notion-utils") return { getText: property => property ?? "" };
      if (name === "@notionhq/client") return {
        isFullPage: () => true,
        Client: class { dataSources = { query: async () => {
          calls++;
          return { results: found ? [{ properties: { "힌트": content, "정답": "답/A/B" } }] : [] };
        } }; },
      };
      return load(name);
    });
    const request = body => new Request("http://unit.test/hints", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const first = await (await api.POST(request({ code: "0003", reveal: "hint" }))).json();
    assert.equal(first.content, "힌트 하나");
    assert.equal(first.hintNumber, 1);
    assert.equal(first.totalHints, 3);
    assert.equal(JSON.stringify(first).includes("힌트 둘"), false);
    assert.equal(JSON.stringify(first).includes("답/A/B"), false);
    const second = await (await api.POST(request({ code: "0003", reveal: "hint", hintNumber: 2 }))).json();
    assert.equal(second.content, "힌트 둘");
    assert.equal(second.hintNumber, 2);
    const third = await (await api.POST(request({ code: "0003", reveal: "hint", hintNumber: 3 }))).json();
    assert.equal(third.content, "힌트 셋");
    const before = calls;
    for (const value of [0, -1, 1.5, "2", null, 1001]) {
      assert.equal((await api.POST(request({ code: "0003", reveal: "hint", hintNumber: value }))).status, 400);
    }
    assert.equal(calls, before, "invalid hint numbers must not query Notion");
    assert.equal((await api.POST(request({ code: "0003", reveal: "hint", hintNumber: 4 }))).status, 404);
    const answer = await (await api.POST(request({ code: "0003", reveal: "answer" }))).json();
    assert.equal(answer.content, "답/A/B");
    assert.equal(answer.hintNumber, undefined);
    content = " \n/\n ";
    assert.equal((await api.POST(request({ code: "0003", reveal: "hint" }))).status, 404);
    found = false;
    assert.equal((await api.POST(request({ code: "0003", reveal: "hint" }))).status, 404);
  } finally {
    if (old === undefined) delete process.env.NOTION_API_KEY;
    else process.env.NOTION_API_KEY = old;
  }
});
