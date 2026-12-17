# noise-gated-replacement

```mermaid
flowchart TD
    Rule["Record the rule first<br/>blocks, formula, minimum gap"] --> Measure[Measure both configurations<br/>same blocks, same tasks]
    Measure --> Var["Per-task variance<br/>Var = k · Σ p(1−p)"]
    Var --> T["Noise threshold T"]
    T --> Gap{"Mean gap ≥ max(floor, T)?"}
    Gap -->|Yes| Yes[SUPPORTED: candidate may replace]
    Gap -->|"≤ −max(floor, T)"| No[NOT SUPPORTED: keep the baseline]
    Gap -->|Between| Inc[INCONCLUSIVE: keep the baseline]
    Yes --> Human[Human decides]
```

A candidate model (or specialist) looks better than the current one on one series. Replace it only if the measured gap exceeds the **noise between repeated series of the same configuration**, and only by a rule that was written down before the measurement.

## How it works

1. **Record the rule before any data.** Number of blocks, runs per block (`k`), the formula for the threshold, and a minimum gap (`floor`). Date it. The rule has no free parameter to tune afterwards.
2. **Measure both configurations in blocks** of the same tasks, run one after the other on the same host. A block is one series; the count of resolved runs per block is the unit.
3. **Compute the variance per task.** `p_t` is the resolved fraction of task `t` over all runs; `Var = k · Σ p_t (1 − p_t)` is the variance of one block's count.
4. **Compute the threshold.** One unpaired difference: `T = ceil(2 · sqrt(VarA + VarB))`. Mean of `m` differences: `T = ceil(2 · sqrt(ΣVar) / m)`, each cell counted once per difference it enters.
5. **Read the verdict.** Mean gap ≥ `max(floor, T)`: SUPPORTED. Mean gap ≤ −`max(floor, T)`: NOT SUPPORTED. Anything between: INCONCLUSIVE, which keeps the baseline.
6. **Report the caveats beside the verdict**, not after it: what else changed, what the gain is made of, what the data cannot show. A verdict is permission to propose a replacement, not the replacement.

## Where it came from

[`harness-bench` ADR-0005](https://github.com/koydas/harness-bench/blob/main/docs/adr/0005-seed-noise-study.md) fixed the threshold formulas after a difference of 3 runs of 30 had been read as an effect when 2 had been seen with no change at all. Measured on `qwen3:14b`, the noise gave `T = 4` for one unpaired difference.

The rule was then used once, in [`docs/proposals/gpt-oss-20b-noise-study.md`](https://github.com/koydas/harness-bench/blob/main/docs/proposals/gpt-oss-20b-noise-study.md) ([PR #7](https://github.com/koydas/harness-bench/pull/7)), written before the data. It asks whether `gpt-oss:20b` should replace `qwen3:14b` as the candidate for a `code` profile of a local delegation stack, whose rule is that a specialist replaces the default only above the noise threshold. Three blocks of 30 runs each:

| | Blocks | Total | Var (k = 3) |
|---|---|---|---|
| `qwen3:14b` | 10, 6, 8 | 24 / 90 | 1.93 |
| `gpt-oss:20b` | 13, 12, 14 | 39 / 90 | 1.70 |

Gaps per block +3, +6, +6, mean +5.0; `T = ceil(2.20) = 3`; **SUPPORTED**. The [analysis](https://github.com/koydas/harness-bench/blob/main/results/s09c-seeds-gpt-oss-20b/s09c-seeds-gpt-oss-20b-2026-12-17T064105957Z/ANALYSIS.md) lists the caveats below as part of the result.

**An interrupted series.** During the run the Mac switched to battery and low-power mode. The host pin, which the runner checks at both ends of every run, stopped `s09b` after 24 runs. The partial series could not be resumed and no record was edited: `s09b` was rerun from the start once AC power was back, and the partial attempt (kept only as a record) enters no calculation. Correcting the interrupted series by hand would have been a decision taken after seeing data.

## When to use

- You are about to swap a model, a prompt-level specialist or a routing target, and the evidence is a count of passes out of a small number of runs.
- Runs are stochastic and expensive enough that you cannot repeat them until the answer is obvious.
- Someone has already seen a first result: the rule must be fixed because the temptation to choose it afterwards is real.

## When not to use

- The outcome is deterministic. A single run decides, and a threshold on variance is meaningless.
- You need a gain on a property that is not a count (latency, cost): measure it with its own noise.
- You have no repeated blocks of the baseline. Without them there is no variance to read.
- The change is a safety fix or a rollback; do not wait for a statistical verdict.

## Trade-offs

| | |
|---|---|
| **Pro** | A gap of 3 runs of 30 is no longer read as an effect without a reason |
| **Pro** | The rule has no free parameter, so it cannot be tuned to the data |
| **Pro** | Cheap: one formula, no model call, runs offline |
| **Con** | Needs several blocks of both configurations; a night of runs, not a minute |
| **Con** | `T` is a lower bound: a task at 0/9 or 9/9 counts as having no variance |
| **Con** | Low power: a real but small gain lands in INCONCLUSIVE |

## Failure modes

- **Two levers move at once.** In the study the model and `reasoning_effort` changed together (`low` against `none`; `gpt-oss` cannot switch reasoning off). The verdict compares the two *as served*, not the model alone. Say so in the verdict.
- **The seed is not a control.** `gpt-oss` does not honour the seed at temperature above 0 (`check-seed` returned 3 distinct answers out of 3), so each run is an independent sample. That fits the independence the formula assumes, but it also means a run cannot be replayed.
- **The gain is concentrated.** On the four JSON-escaping tasks `gpt-oss` resolved 20 of 36 against 8 of 36; on the six other tasks 19 of 54 against 16 of 54 (mean block gap +1.0). A SUPPORTED verdict on the whole set can hide a gain on one task family and none elsewhere. Report the split before replacing a default for everything.
- **The rule is not provably first.** The study's proposal was committed in the same commit as its data, so git cannot show that the rule came before the data; only the date written in it says so. A rule with no free parameter limits the damage, but commit the rule alone, before the run, to make the order checkable.
- **Blocks that do not share a distribution.** Pooling assumes no drift (thermal, cache, runtime version). Record the host pin and the runner per run, and stop a series whose host changes rather than correcting it.
- **A partial series is edited or reused.** Resuming or patching an interrupted series after seeing outcomes is a choice made on data. Rerun it whole and keep the partial one out of every calculation.
- **Changing the number of blocks after the fact.** `decide()` refuses a block count different from the recorded rule.
- **Reading INCONCLUSIVE as "no difference".** It means this design cannot tell. The baseline stays; the next study sets its own `k` or adds tasks.

See [eval-gate-ratchet](../eval-gate-ratchet/): once the rule and the minimum gap are recorded, a ratchet can pin them so they cannot be loosened. That pattern keeps a bound from moving; this one decides whether a difference is real.

## Offline example

[`impl.mjs`](./impl.mjs) computes the variance, the threshold and the verdict on the published `harness-bench` counts. It is not a statistical package; it carries the ADR-0005 formulas and nothing else.

```bash
node patterns/noise-gated-replacement/impl.mjs
node --test patterns/noise-gated-replacement/impl.test.mjs
```
