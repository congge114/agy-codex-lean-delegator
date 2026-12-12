---
name: external-subagent
description: Delegate ONLY complex core business logic, deep multi-file refactors (>=4 tightly coupled core files), or high-difficulty algorithm/concurrency implementation to the user's configured Direct-API model or Native OpenAI Codex engine via agy-powertools_external MCP. Keep exploration, planning, types, configs, utilities, boilerplate, docs, reviews, and small fixes on the parent agent.
---

# External Subagent Delegation (High-Parent / Low-Codex Zero-Hook MCP)

Use this skill ONLY when a task genuinely meets the strict delegation gate below for `agy-powertools_external` (`子智能体 (Powertools)`). Maximize parent-agent reasoning/work share and minimize external/Codex call frequency, context size, and token spend.

## 1. Strict Division of Labor (Parent-First Gate)

- **Keep on the parent agent (DO NOT delegate to Codex / external workers)**:
  - All upfront and closing work: requirement breakdown, codebase exploration, searching, reading files, architecture design, exact file/line localization, interface/type/data-structure design, edge-case derivation, code review (`git diff`), full test regression, and final summaries.
  - All routine or bounded edits: config files (JSON/YAML/TOML/env/build), type definitions, simple utility functions, CRUD/glue/boilerplate code, docs/comments/README, small bug fixes, narrow unit tests, and single-file or <= ~150-line clear changes.
  - Small post-delegation fixups (<= 30 lines, missing imports, minor type/edge-case tweaks): fix locally on the parent agent instead of calling the worker again.
  - Browser automation, `search_web`, and third-party MCP servers or external SaaS integrations.
- **Delegate to `agy-powertools_external` ONLY when at least one holds**:
  1. Complex core business logic (multi-state machines, deep domain rule engines, intricate transactional orchestration).
  2. Deep multi-file refactor (>= 4 tightly coupled core modules requiring substantial logic rewrites, not mechanical renames).
  3. High-difficulty algorithms, concurrency/locking, binary protocols, or performance-critical numerical code.
  4. The user explicitly asks to delegate to Codex / an external worker (the parent agent must still finish 100% of research, file localization, and contract design first).

## 2. Compact Task Brief & Batching Rules (Mandatory Before Calling)

- **Never pass** parent chain-of-thought, conversation history, background stories, rejected alternatives, or full file dumps.
- **Task Brief budget**: <= ~150 lines / ~1500 tokens containing ONLY:
  1. `Goal`: 1–3 concise acceptance bullets.
  2. `Target Files & Exact Edits`: exact relative paths + line/function anchors + deterministic change instructions.
  3. `Contracts & Edge Cases`: finalized signatures, I/O types, and edge/error rules already derived by the parent.
  4. `Anchor Snippets`: minimal 5–20 line local snippets around edit points so the worker does not scan the repo.
  5. `Do Not Touch`: out-of-scope modules/interfaces.
  6. `Verify`: 1 narrow verification command (single test file or syntax/type check; never full-repo heavy suites), with an instruction to attempt at most 1 self-fix before stopping and reporting errors in 3–6 lines.
- **Batch into a single call**: combine all related heavy edits for a task into ONE `external_worker_run` call. Do not split small changes across multiple calls or fan out parallel workers unless slices are genuinely massive and strictly orthogonal.
- **Lean Codex defaults & retry cap**:
  - Prefer `ephemeral: true` and `reasoningEffort: "low"` for Codex (escalate to `"medium"` only for truly complex algorithms or deep refactors; never use `high`/`xhigh`/`max`/`ultra` unless explicitly requested by the user).
  - Avoid multi-turn `sessionId` follow-ups unless strictly needed (replaying thread history multiplies input tokens).
  - Cap re-delegation retries at **<= 1** (and only for major core-logic drift, using a minimal delta brief). Fix minor issues directly on the parent agent.

## 3. Available MCP Tools (`agy-powertools_external`)

Call these 3 tools directly with `call_mcp_tool`:

1. `external_list_workers`
   - Checks whether external subagents are enabled (`enabled: true/false`), inspects the user's configured default target and permission ceiling, reports local OpenAI Codex availability plus its dynamic `codex.models` catalog (with exact case-sensitive slugs and per-model `supportedReasoningEfforts`), lists Direct-API providers, and returns live `activeWorkers` and `recentWorkers`.
   - Optional argument: `forceCodexCatalog` (boolean, bypasses cache).
2. `external_ask`
   - Reserved for rare, high-stakes single-turn second opinions only (do not use for routine Q&A, code explanations, or standard reviews).
   - Arguments: `prompt` (required), plus optional `target`, `systemPrompt`, `reasoningEffort`, `serviceTier`, `images`, `ephemeral` (defaults to `true` for Codex), `timeoutMs`.
3. `external_worker_run`
   - Autonomous workspace subagent with background execution, live session persistence, diff tracking, and context/speed telemetry.
   - Always pass `prompt` (compact Task Brief) and the absolute project `cwd` when starting a worker or following up. For `waitOnly: true`, pass `sessionId` and omit `prompt` and `cwd`.
   - Optional arguments: `target`, `sessionId`, `role`, `permission`, `reasoningEffort`, `serviceTier`, `images`, `ephemeral`, `maxSteps` (Direct-API default 8, max 16), `timeoutMs` (default `1800000` = 30 min, max `3600000` = 60 min), `idleTimeoutMs` (default `900000` = 15 min), `waitMs` (default `120000`, max `150000`), `async`.

## 4. Target Formats and Exact Model Slugs

- **Direct-API target**: `<providerId>::<model>` across the 4 Direct-API protocols (`openai`, `openai-responses`, `anthropic`, `gemini`).
- **Native OpenAI Codex targets**:
  - **Ask before launching**: if the user did not explicitly name a Codex model in the current turn, check available models via `external_list_workers` (if needed) and **ask the user which Codex model to use** before calling `external_worker_run` / `external_ask` (offering their local catalog slugs or `codex::default` from `~/.codex/config.toml`). Skip asking if the user already specified a model.
  - `codex::default` uses the user's local Codex default model from `~/.codex/config.toml`.
  - `codex::<exact_slug>` targets a specific Codex model. Always preserve the **exact case-sensitive slug** returned by `external_list_workers`.
  - Pass `reasoningEffort` only with an effort value listed in that model's `supportedReasoningEfforts` (`low` by default for lean execution; omit to inherit configured `externalCodexEffort` or lean `low` default).
  - Pass `serviceTier` only when explicitly overriding the Codex speed tier.

## 5. Long-Running Tasks and Low-Frequency Wait

Antigravity enforces a hard 3-minute (`180s`) deadline per MCP tool call:

- **Use long waits, never tight polling**: keep `waitMs` at the default `120000` (or up to `150000`) when launching or calling `external_worker_run({ sessionId, waitOnly: true })`. **Never** poll in a loop with `waitMs: 0`.
- **Fast tasks (< `waitMs`)**: complete and return `{ ok: true, status: "completed", text, touchedFiles, ... }` in a single tool call.
- **Long tasks (> `waitMs`)**: yield `{ ok: true, status: "running", stillRunning: true, sessionId, ... }` without aborting the worker. Call `external_worker_run({ sessionId, waitOnly: true })` (keeping default `waitMs`) to await the next slice.
- **Never re-send the prompt or treat `stillRunning: true` as a failure**.

## 6. Permission Ceiling and Disabled State

- External subagents run only when enabled in Powertools Settings (`externalSubagents: true`). When turned off, `external_ask` and `external_worker_run` return `{ ok: false, code: "disabled", error: "Powertools external subagents are disabled in Settings." }`.
- Request the minimum permission needed (`workspace-write` for code edits; `full-access` requires explicit request + ceiling and is Codex-only).
- Pass `parentConversationId` when known so sessions attribute cleanly in the Powertools overview.
