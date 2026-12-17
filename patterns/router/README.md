# router

```mermaid
flowchart TD
    Input([Task input]) --> Router[Router agent]
    Router --> C{Category}
    C -- BUG_FIX --> B[Bug-fix agent]
    C -- FEATURE --> F[Feature agent]
    C -- REFACTOR --> R[Refactor agent]
    C -- SECURITY --> S[Security agent]
    B & F & R & S --> Done([Result])
```

A classifier agent analyzes the input and dispatches to the appropriate specialist agent. The routing decision is made once, upfront — no specialist ever sees tasks outside its domain.

## How it works

1. The **router** agent classifies the input into a known category (e.g. `BUG_FIX`, `FEATURE`, `REFACTOR`, `SECURITY`).
2. The category determines which **specialist** agent receives the task.
3. The specialist processes the task with a focused system prompt.
4. Effort is allocated per role: the router runs at `low` effort with a `max_tokens` smaller than the specialist's but sized for reasoning plus the one-word answer (see [Failure modes](#failure-modes)); the specialist gets the budget at `medium`. Same model, one cache namespace — measure this before reaching for a cheaper classifier model.

## When to use

- Pipelines where input type varies significantly and a single generalist agent produces worse results than a specialist.
- Systems where you want each agent's context to stay narrow and auditable.

## When not to use

- Tasks that span multiple categories at once (e.g. a bug fix that also requires a security patch) — the router will misclassify or you'll need a second pass.
- When the category set is unstable — adding new categories requires rewriting the router prompt.
- When the caller already names the task — route by rule (below).

## Variant: routing by rule

If the input arrives with its task already named, look the specialist up in a table. An MCP tool named `symbols` always goes to the symbols specialist; asking a model to rediscover that adds a chance of misclassification and the cost of a call, for no information gained.

```js
const ROUTES = new Map([["symbols", symbolsSpecialist], ["summarize", summarizeSpecialist]]);
const specialist = ROUTES.get(toolName);
if (!specialist) throw new Error(`no route for tool: ${toolName}`);
```

Keep the classifier for inputs that are really ambiguous, such as free text with no declared task.

## Trade-offs

| | |
|---|---|
| **Pro** | Each specialist is focused — smaller prompt, better results |
| **Pro** | Easy to add specialists without touching existing ones |
| **Pro** | Routing cost stays small next to the specialist call when the router runs at low effort |
| **Con** | Misclassification silently sends the task to the wrong agent |
| **Con** | Tasks that span categories require either multi-label routing or a fallback generalist |

## Failure modes

- **Misclassification** — the router picks the wrong category; the specialist produces a confident but irrelevant result.
- **Unknown category** — input doesn't fit any known category; the router hallucinates a label or falls through to a default.
- **Reasoning eats the router's budget** — on a reasoning model, `max_tokens` covers reasoning and answer, so a cap sized for "one word out" can be spent before the word starts: the visible answer is empty or cut. A public measurement, made on a seed check rather than a router: [harness-bench#8](https://github.com/koydas/harness-bench/pull/8) reports `gpt-oss:20b` returning 4 empty answers out of 4 at a 64-token cap (`finish_reason: length`), and raises that check's cap to 2048 when `reasoning_effort` is set and not `none`. That figure belongs to that model and task; measure your own. To guard a router:
  - read `finish_reason` / `stop_reason` before the content: `length` (`max_tokens` on the Claude API) with no content means the budget ran out, not that a category was chosen;
  - size `max_tokens` for reasoning plus answer;
  - treat an empty answer as an explicit routing error, never as a default category. `impl.mjs` throws on any `stop_reason` other than `end_turn` and on empty text.
