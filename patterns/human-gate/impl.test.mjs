import assert from "node:assert/strict";
import test from "node:test";
import { humanGatePipeline } from "./impl.mjs";

function reply(text) {
  return { stop_reason: "end_turn", content: [{ type: "text", text }] };
}

function scenario(answer, candidate = reply("proposed change")) {
  const events = [];
  const responses = [candidate, reply("merged")];
  const client = {
    messages: {
      async create({ messages }) {
        events.push(messages[0].content);
        return responses.shift();
      },
    },
  };
  const ask = async () => {
    events.push("asked");
    return answer;
  };
  return { events, run: () => humanGatePipeline("task", { client, ask }) };
}

test("only yes sends the reviewed solution to the merge agent, once", async () => {
  const { events, run } = scenario("yes");
  assert.deepEqual(await run(), { approved: true });
  assert.deepEqual(events, ["task", "asked", "Merge this solution:\nproposed change"]);
});

for (const answer of ["no", "maybe", "", undefined]) {
  test(`no action for answer ${JSON.stringify(answer)}`, async () => {
    const { events, run } = scenario(answer);
    assert.deepEqual(await run(), { approved: false });
    assert.deepEqual(events, ["task", "asked"]);
  });
}

test("a refusal halts before the question", async () => {
  const { events, run } = scenario("yes", { stop_reason: "refusal", content: [] });
  const result = await run();
  assert.equal(result.approved, false);
  assert.match(result.reason, /refused/);
  assert.deepEqual(events, ["task"]);
});

for (const [label, response] of [
  ["truncated answer", { ...reply("partial"), stop_reason: "max_tokens" }],
  ["empty answer", reply("  ")],
  ["missing text", { stop_reason: "end_turn", content: [{ type: "thinking" }] }],
]) {
  test(`${label} never reaches the question or merge`, async () => {
    const { events, run } = scenario("yes", response);
    await assert.rejects(run, /no usable answer/);
    assert.deepEqual(events, ["task"]);
  });
}
