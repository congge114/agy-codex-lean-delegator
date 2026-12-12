---
name: external-subagent
description: Balanced, low-overhead delegation from Antigravity to the user's configured Direct-API model or Native OpenAI Codex engine via agy-powertools_external MCP. Delegate substantive feature coding, multi-file edits/refactors, core business logic, algorithms/concurrency, test suites, or user-requested Codex tasks; keep broad discovery, planning, tiny quick tweaks, and final review on the parent agent.
---

# External Subagent Delegation (Balanced Lean Zero-Hook MCP)

Use `agy-powertools_external` (`子智能体 (Powertools)`) with **rational, strengths-based division of labor** — do not artificially force the parent agent to hoard all coding, while keeping calls batched, briefs compact, runtime flags lean, and retries strictly bounded.

## 1. Balanced Division of Labor

- **Best handled directly on the parent agent**:
  - Upfront and closing orchestration: requirement breakdown, broad codebase/doc exploration, architecture design, finalized contracts/interfaces, code review (`git diff`), integration regression checks, and concise user summaries.
  - Tiny or immediate edits: quick typos, minor config/doc tweaks, trivial fixes (`<= ~30` lines), or small post-delegation polish (`<= 30` lines, missing imports, minor lint/type tweaks).
  - Browser automation, `search_web`, and third-party MCP servers or external SaaS integrations.
- **Well-suited to delegate via `agy-powertools_external`**:
  1. Substantive feature implementation and multi-file edits once target files and contracts are clear.
  2. Core business logic and multi-module refactors (state machines, domain rule engines, transactional flows).
  3. Algorithms, concurrency/locking, systems code, and unit/integration test suites.
  4. Tasks where the user explicitly asks to delegate to Codex / an external worker (the parent agent still prepares a clear, localized Task Brief first).

## 2. Compact Task Brief & Batching Rules (Mandatory Before Calling)

- **Avoid bloat**: never pass parent chain-of-thought, conversation history, background stories, rejected alternatives, or full file dumps.
- **Task Brief budget**: <= ~150 lines / ~1500 tokens containing ONLY:
  1. `Goal`: 1–3 concise acceptance bullets.
  2. `Target Files & Exact Edits`: exact relative paths + line/function anchors + clear change instructions.
  3. `Contracts & Edge Cases`: finalized signatures, I/O types, and key edge/error rules.
  4. `Anchor Snippets`: minimal 5–20 line local snippets around edit points so the worker does not scan the repo.
  5. `Do Not Touch`: out-of-scope modules/interfaces.
  6. `Verify`: 1 narrow verification command (single test file or syntax/type check; never full-repo heavy suites), with an instruction to attempt at most 1 self-fix before stopping and reporting errors in 3–6 lines.
- **Batch into a single call**: combine all related edits for a task into ONE `external_worker_run` call rather than splitting small changes across multiple fragmented calls.
- **Lean Codex defaults & retry cap**:
  - Prefer `ephemeral: true`; use `reasoningEffort: "low"` for well-specified feature edits and `"medium"` for complex core logic, algorithms, or deep refactors (reserve `high`/`xhigh`/`max` for explicit user requests).
  - Avoid unnecessary multi-turn `sessionId` follow-ups when a single batched brief suffices.
  - Cap re-delegation retries at **<= 1** (using a minimal delta brief for substantial drift). Fix minor `<= 30`-line polish directly on the parent agent.

## 3. Available MCP Tools (`agy-powertools_external`)

Call these 3 tools directly with `call_mcp_tool`:

1. `external_list_workers`
   - Checks whether external subagents are enabled (`enabled: true/false`), inspects the user's configured default target and permission ceiling, reports local OpenAI Codex availability plus its dynamic `codex.models` catalog (with exact case-sensitive slugs and per-model `supportedReasoningEfforts`), lists Direct-API providers, and returns live `activeWorkers` and `recentWorkers`.
   - Optional argument: `forceCodexCatalog` (boolean, bypasses cache).
2. `external_ask`
   - Fast single-turn second-opinion or targeted review calls (avoid dumping long transcripts).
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
  - Pass `reasoningEffort` only with an effort value listed in that model's `supportedReasoningEfforts` (`low` by default, `medium` for complex tasks).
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
