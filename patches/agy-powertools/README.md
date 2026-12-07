# Optional Patch for `agy-powertools` (External Subagents)

> **Upstream Attribution:** This patch targets locally installed [`agy-powertools`](https://github.com/WhiteBr1ck/agy-powertools) (MIT License, tested against `v2.19.19`). This repository does **not** redistribute `agy-powertools`; it only provides a reversible patcher script and an updated `external-subagent` skill prompt.

## What This Patch Changes

| Target File | Default (`agy-powertools`) | Patched (High-Parent / Low-Codex) |
| --- | --- | --- |
| `skills/external-subagent/SKILL.md` (cached in `optional-components/`) | Delegates repo exploration, reading, search, coding, debugging, tests, reviews, and parallel slices | Keeps exploration, planning, types, configs, utilities, boilerplate, docs, reviews, and small fixes on parent; strictly gates Codex to complex core logic / deep multi-file refactors / hard algorithms |
| `scripts/external-agent-mcp.mjs` | Generic delegation descriptions; disk status polling capped at `250ms` | Tight delegation & compact Task Brief guidance in MCP tool schemas; disk polling throttled to `250ms–2000ms` (8x lower during 120s waits); discourages tight `waitMs: 0` loops |
| `lib/external-agent.mjs` | `ABORT_POLL_MS=250`, `MAX_LLM_TURN_RETRIES=2`, `DEFAULT_MAX_STEPS=12`, `HARD_MAX_STEPS=32`; Codex effort left unset; Codex `ask` persists rollout | `ABORT_POLL_MS=1500`, `MAX_LLM_TURN_RETRIES=1`, `DEFAULT_MAX_STEPS=8`, `HARD_MAX_STEPS=16`; lean Direct-API `systemPrompt`; safe default `reasoningEffort="low"` for Codex when unset; `ephemeral=true` default for single-turn Codex `ask` |
| `lib/codex-bridge.mjs` | `ROLLOUT_SCAN_THROTTLE_MS=250`; loads all Codex Desktop plugins, memories, and MCP servers | `ROLLOUT_SCAN_THROTTLE_MS=2000`; dynamically disables `memories`, `plugins`, `apps`, `browser_use`, and locally configured `config.toml` MCP servers (set `AGY_CODEX_FULL_RUNTIME=1` to bypass) |
| `.agy-install.json` | Original file hashes | Automatically synchronized SHA-256 manifest so toggling `externalSubagents` in Settings passes checksum validation cleanly |

## Usage

```bash
# Check current patch status
node patches/agy-powertools/apply-powertools-patch.mjs --status

# Preview without writing files
node patches/agy-powertools/apply-powertools-patch.mjs --apply --dry-run

# Apply patch (creates automatic backup under plugin_data/agy-powertools/lean-delegator-backup/)
node patches/agy-powertools/apply-powertools-patch.mjs --apply

# Rollback to exact original files
node patches/agy-powertools/apply-powertools-patch.mjs --rollback
```

## Notes

- Restart Antigravity after applying or rolling back when `externalSubagents` is enabled.
- Running an in-app `agy-powertools` upgrade later will overwrite files inside `~/.gemini/config/plugins/agy-powertools/`; re-run `--status` / `--apply` after upgrading if desired.
