import { test } from "node:test";
import assert from "node:assert/strict";
import { variance, threshold, verdict, decide, QWEN3, GPT_OSS, RULE } from "./impl.mjs";

const close = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} vs ${b}`);

test("variance reproduces the published figures (ADR-0005, s09 analysis)", () => {
  close(variance(QWEN3, 3), 1.93);
  close(variance(GPT_OSS, 3), 1.7);
});
test("single difference: ceil(2*sqrt(VarA+VarB)); mean of m: divided by m", () => {
  assert.equal(threshold([1.93, 1.93]), 4); // ADR-0005 amendment: T = 4
  assert.equal(threshold([1.93, 1.7, 1.93, 1.7, 1.93, 1.7], 3), 3);
});
test("the gpt-oss:20b study is SUPPORTED: mean +5.0 against T = 3", () => {
  const r = decide(RULE, QWEN3, GPT_OSS);
  assert.deepEqual(r.diffs, [3, 6, 6]);
  assert.equal(r.mean, 5);
  assert.equal(r.T, 3);
  assert.equal(r.verdict, "SUPPORTED");
});
test("the floor of 3 applies when T is smaller; a gap inside the band is INCONCLUSIVE", () => {
  assert.equal(verdict([2, 2, 2], 1, 3).verdict, "INCONCLUSIVE");
  assert.equal(verdict([3, 3, 3], 1, 3).verdict, "SUPPORTED");
});
test("a gap past the noise in the other direction is NOT SUPPORTED", () => {
  assert.equal(verdict([-4, -5, -6], 3, 3).verdict, "NOT SUPPORTED");
});
test("the same gap can be real or noise depending on the variance", () => {
  assert.equal(verdict([4, 4, 4], threshold([1.9, 1.7, 1.9, 1.7, 1.9, 1.7], 3), 3).verdict, "SUPPORTED");
  assert.equal(verdict([4, 4, 4], threshold([40, 40, 40, 40, 40, 40], 3), 3).verdict, "INCONCLUSIVE");
});
test("refuses a block count that differs from the recorded rule", () => {
  const extra = { ...GPT_OSS, blocks: [13, 12, 14, 20] };
  assert.throws(() => decide(RULE, QWEN3, extra), /rule fixed 3 blocks/);
});
