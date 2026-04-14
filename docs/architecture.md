# Architecture

This project is evolving from a single-file harness into a small fuzzing system.
The current `scripts/agent-policy-fuzz.ts` entrypoint remains the runnable path.
The new `src/` tree defines the intended long-term structure so we can migrate
incrementally without breaking current workflows.

## Design goals

1. Keep a stable execution path for OpenClaw policy fuzzing.
2. Separate input generation from execution.
3. Make corpus reuse possible across OpenClaw versions and configurations.
4. Keep oracles explicit and evidence-focused.
5. Support both deterministic template generation and LLM-assisted generation.

## Proposed layers

### `src/core/`

Shared contracts and data types used across the project.

- `types.ts`: canonical run/case/finding types
- `interfaces.ts`: generator / corpus / runner / oracle / progress contracts

### `src/generators/`

Produces candidate fuzz cases.

- `template-generator.ts`
  - deterministic path-family and policy-matrix generation
  - best for reproducible coverage and regression suites
- `llm-generator.ts`
  - LLM-assisted candidate generation
  - best for novel variants and adversarial expressions

### `src/corpus/`

Stores, loads, and deduplicates generated cases.

- `file-corpus.ts`
  - JSONL-oriented corpus store
  - enables "generate once, replay many times"

### `src/runner/`

Executes cases against OpenClaw and captures traces.

- `openclaw-runner.ts`
  - adapter for OpenClaw ingress/tool-policy execution
  - long term: support both heavy agent-loop execution and lightweight policy-only execution

### `src/oracle/`

Decides whether a run is interesting or violating policy.

- `policy-oracle.ts`
  - path-family expectations
  - tool enablement expectations
  - consistency checks across equivalent variants

### `src/ui/`

Run progress and operator feedback.

- `console-ui.ts`
  - plan summary
  - scenario/case progress
  - final summary rendering

## Recommended execution model

### Phase 1: deterministic policy fuzz

1. Template generator emits path-family cases.
2. Runner executes them against OpenClaw.
3. Policy oracle scores them.
4. Corpus and evidence are written to disk.

This is the most stable mode and should remain the regression baseline.

### Phase 2: LLM-assisted corpus expansion

1. Template generator provides seed cases.
2. LLM generator proposes additional variants.
3. Corpus store deduplicates and persists them.
4. Runner replays the corpus through the same execution/oracle pipeline.

This keeps LLM use on the generation side, not directly coupled to execution.

### Phase 3: feedback-guided generation

1. Prior findings, near-misses, and blocked paths feed back into the generator.
2. LLM or hybrid generators propose more adversarial variants.
3. Runner and oracle remain unchanged.

## Why this split matters

- The runner must stay reproducible.
- The oracle must stay explainable.
- The generator can be experimental.

That means we can safely change input creativity without destabilizing evidence collection.

## Migration plan

1. Keep `scripts/agent-policy-fuzz.ts` as the only entrypoint.
2. Move shared types and rendering helpers into `src/`.
3. Extract deterministic case generation into `src/generators/template-generator.ts`.
4. Extract policy-only execution into `src/runner/openclaw-runner.ts`.
5. Add `src/generators/llm-generator.ts` without changing the runner/oracle contracts.

## Current status

- Runnable: `scripts/agent-policy-fuzz.ts`
- Stable modes:
  - baseline / deny-read
  - policy matrix
  - workspace-only checks
- Scaffolded for next step:
  - `src/core/*`
  - `src/generators/*`
  - `src/corpus/*`
  - `src/runner/*`
  - `src/oracle/*`
  - `src/ui/*`
