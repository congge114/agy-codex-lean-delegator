# agy-codex-lean-delegator

**English** | [简体中文](README.md)

A **balanced, low-overhead** delegation kit for **Antigravity + local OpenAI Codex CLI** workflows.

Goal: **divide work rationally by each agent's strengths while eliminating Codex's hidden startup bloat, vague repo scanning, fragmented calls, and unbounded retries.** Antigravity leads planning, context discovery, tiny quick tweaks, and final review; Codex handles substantive feature coding, multi-file refactors, core logic, algorithms, and test suites through a compact Task Brief, interactive model confirmation before launch, and lean runtime flags.

---

## Why Default Delegation Burns Codex Quota

| Issue | Typical Default Setup | This Kit |
| --- | --- | --- |
| **Unstructured handoffs** | Sends vague discovery or tiny micro-tweaks to Codex, forcing full-repo scanning | Balanced strengths-based division: Antigravity handles discovery, contracts, tiny `<= 30`-line tweaks, and final review; Codex handles substantive feature coding, multi-file edits/refactors, core logic, algorithms, and test suites |
| **Bloated or vague briefs** | Either too vague (forcing Codex to scan the whole repo) or dumps long chain-of-thought and chat history | Fixed 6-section Task Brief (`<= 150` lines) with exact file/line anchors, finalized contracts, 5–20 line snippets, and 1 narrow verify command |
| **Hidden startup bloat** | `codex exec` loads `memories`, `plugins`, `apps`, `browser_use`, and all configured MCP servers from `config.toml` before reading the task | Zero-dependency `codex-lean-exec.mjs` launcher dynamically inspects `$CODEX_HOME/config.toml`, disables only MCP servers that actually exist, turns off background features, and enables `--ephemeral` |
| **Opaque model/effort & stale flags** | Silently locks an expensive model/effort and passes legacy `--full-auto` (rejected by newer Codex CLI) | Asks which Codex model to use before launching (unless already specified), matches `low`/`medium` effort to complexity, and uses `-s workspace-write` |
| **Fragmented calls & unbounded retries** | Splits tiny changes across multiple calls and re-invokes Codex on minor review tweaks | Single batched call per requirement; parent fixes `<= 30`-line deviations locally; hard retry cap of `1` |
| **Aggressive polling/retries (`agy-powertools`)** | `250ms` disk/abort/rollout polling, 2 turn retries, 12–32 step caps | Optional reversible patcher widens polling 6–8x, caps turn retries at `1` and Direct-API steps at `8/16`, defaults Codex effort to `low`, and syncs `.agy-install.json` SHA-256 |

---

## Repository Layout

```text
.
├── skills/codex-delegator/SKILL.md            # Antigravity delegation skill (balanced division + ask-model + compact brief + batch/retry caps)
├── codex/AGENTS.md                            # Codex Lean Worker Mode global discipline
├── bin/codex-lean-exec.mjs                    # Portable, zero-dependency low-overhead `codex exec` launcher
├── patches/agy-powertools/
│   ├── external-subagent.SKILL.md             # Balanced lean `external-subagent` skill template
│   ├── apply-powertools-patch.mjs             # Reversible, checksum-safe patcher for local `agy-powertools`
│   └── README.md                              # Patch reference & MIT upstream attribution
└── scripts/
    ├── install.mjs                            # One-command installer with automatic original backup
    ├── uninstall.mjs                          # Exact restore / rollback
    └── smoke-test.mjs                         # Zero-API-cost offline tests + secret/privacy scanner
```

---

## Quick Start

Requirements: Node.js `>= 20` (`>= 22.13` recommended), Antigravity, and local `codex` CLI.

```bash
# Install codex-delegator skill + codex-lean-exec launcher + ~/.codex/AGENTS.md
node scripts/install.mjs

# Also apply the optional reversible patch to local agy-powertools
node scripts/install.mjs --with-powertools
```

Flags: `--dry-run`, `--skip-agents-md`, `--with-powertools`.

> Start a new Antigravity conversation (or restart Antigravity) after installing so the updated skill trigger description is reloaded.

### Preview `codex-lean-exec.mjs` (0 API calls)

```bash
node "$HOME/.gemini/skills/codex-delegator/scripts/codex-lean-exec.mjs" --dry-run
```

Environment variables:
- `AGY_CODEX_MODEL`: optional default Codex model slug (omitted -> follows `~/.codex/config.toml`)
- `AGY_CODEX_EFFORT`: default reasoning effort (`low`)
- `AGY_CODEX_FULL_RUNTIME=1`: bypass lean runtime overrides when full plugins/MCPs are needed

---

## Rollback / Uninstall

```bash
# Restore original pre-install configs and rollback agy-powertools patch
node scripts/uninstall.mjs

# Or rollback agy-powertools patch only
node patches/agy-powertools/apply-powertools-patch.mjs --rollback
```

---

## Verification (Zero API Spend)

```bash
node scripts/smoke-test.mjs
```

---

## License & Attribution

- Licensed under the **MIT License** ([LICENSE](LICENSE)).
- The optional patcher under `patches/agy-powertools/` targets [`WhiteBr1ck/agy-powertools`](https://github.com/WhiteBr1ck/agy-powertools) (MIT License) without redistributing its upstream source tree.
