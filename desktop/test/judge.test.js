"use strict";
// The verdict on a pressed application: the same cases as backend/tests/autoapply/test_judge.py.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { judge } = require("../src/auto/judge");

const file = path.join(__dirname, "..", "..", "backend", "tests", "autoapply", "judge_cases.json");
const have = fs.existsSync(file);

test("the desktop judges every shared case as the server does", { skip: !have && "backend not present" }, () => {
  for (const c of JSON.parse(fs.readFileSync(file, "utf8"))) {
    const got = judge(c.before, c.after, c.requests, { final: Boolean(c.final) });
    assert.deepEqual([got.outcome, got.clear, got.why], [c.want, c.clear, c.why], c.name);
    if ("evidence" in c) assert.equal(got.evidence, c.evidence, c.name);
  }
});
