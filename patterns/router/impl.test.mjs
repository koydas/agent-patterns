import { test } from "node:test";
import assert from "node:assert/strict";
import { readText, router } from "./impl.mjs";

const reply = (stop_reason, ...content) => ({ stop_reason, content });
const thinking = { type: "thinking", thinking: "..." };
const text = (t) => ({ type: "text", text: t });

/** Stub for the model: the first call is the classifier, the next ones are specialists. */
function stub(classifierResponse) {
  const calls = [];
  const run = async (system) => {
    calls.push(system);
    return calls.length === 1 ? readText(classifierResponse) : "done";
  };
  return { calls, run };
}

for (const [name, response] of [
  ["no text block", reply("end_turn", thinking)],
  ["an empty text block", reply("end_turn", thinking, text(""))],
  ["a whitespace-only text block", reply("end_turn", text(" \n"))],
  ["a budget spent before the answer (max_tokens)", reply("max_tokens", thinking)],
  ["a label cut at max_tokens", reply("max_tokens", text("BUG"))],
]) {
  test(`${name} is a routing error: no specialist is called`, async () => {
    const { calls, run } = stub(response);
    await assert.rejects(router("fix the login", { run }), /no usable answer/);
    assert.equal(calls.length, 1, "only the classifier ran");
  });
}

test("a known label reaches its specialist", async () => {
  const { calls, run } = stub(reply("end_turn", thinking, text("BUG_FIX\n")));
  assert.equal((await router("fix the login", { run })).category, "BUG_FIX");
  assert.match(calls[1], /bug-fix specialist/);
});
