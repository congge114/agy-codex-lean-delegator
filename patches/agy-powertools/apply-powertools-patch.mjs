#!/usr/bin/env node
/**
 * apply-powertools-patch.mjs
 *
 * Reversible, checksum-safe patcher for locally installed `agy-powertools`
 * (upstream: https://github.com/WhiteBr1ck/agy-powertools, MIT License).
 *
 * Applies High-Parent / Low-Codex optimizations:
 *   1. Tightens MCP tool descriptions & disk polling interval (250ms -> 250-2000ms)
 *   2. Tunes external-agent limits: ABORT_POLL_MS (250 -> 1500), MAX_LLM_TURN_RETRIES (2 -> 1),
 *      DEFAULT_MAX_STEPS (12 -> 8), HARD_MAX_STEPS (32 -> 16), lean Direct-API systemPrompt,
 *      safe default reasoningEffort='low' for Codex workers/ask, ephemeral=true for Codex ask
 *   3. Tunes codex-bridge: ROLLOUT_SCAN_THROTTLE_MS (250 -> 2000) & dynamically disables
 *      memories/plugins/apps/browser_use + configured MCP servers unless AGY_CODEX_FULL_RUNTIME=1
 *   4. Replaces cached optional `skills/external-subagent/SKILL.md` with lean routing rules
 *   5. Synchronizes `.agy-install.json` SHA-256 manifest and verifies 100% file integrity
 */

import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const LEAN_SKILL_SRC = join(__dirname, 'external-subagent.SKILL.md');

const sha256 = buf => createHash('sha256').update(buf).digest('hex');
const normalizeLf = text => String(text).replace(/\r\n/g, '\n');
const detectEol = text => (String(text).includes('\r\n') ? '\r\n' : '\n');
const restoreEol = (lfText, eol) => (eol === '\r\n' ? lfText.replace(/\n/g, '\r\n') : lfText);

const PATCH_SPECS = [
  {
    relPath: 'scripts/external-agent-mcp.mjs',
    hunks: [
      {
        id: 'mcp-wait-messages',
        from: [
          "const STILL_RUNNING_MESSAGE = 'Worker is still running in the background. Call external_worker_run({ sessionId, waitOnly: true }) to continue waiting without restarting.';",
          "const LIST_WORKERS_WAIT_HINT = 'Active workers continue running in the background across MCP calls. Call external_worker_run({ sessionId, waitOnly: true }) to continue waiting for any active worker without restarting it.';"
        ].join('\n'),
        to: [
          "const STILL_RUNNING_MESSAGE = 'Worker is still running in the background. Call external_worker_run({ sessionId, waitOnly: true }) using the default long wait (120000-150000ms) instead of tight waitMs: 0 polling loops.';",
          "const LIST_WORKERS_WAIT_HINT = 'Active workers continue running in the background across MCP calls. Call external_worker_run({ sessionId, waitOnly: true }) with the default long wait (120000-150000ms) to await completion without restarting or tight polling.';"
        ].join('\n')
      },
      {
        id: 'mcp-ask-desc',
        from: [
          "    name: 'external_ask',",
          "    description: 'Send a fast single-turn question, code explanation, or second-opinion request to the user configured Direct-API model or Native OpenAI Codex target (子智能体 (Powertools)). Returns a disabled notice when external subagents are turned off in Settings.',"
        ].join('\n'),
        to: [
          "    name: 'external_ask',",
          "    description: 'Send a rare, high-stakes single-turn second-opinion request to the user configured Direct-API model or Native OpenAI Codex target (子智能体 (Powertools)). Keep routine questions, code explanations, planning, and reviews on the parent agent to minimize Codex/external token usage. Returns a disabled notice when external subagents are turned off in Settings.',"
        ].join('\n')
      },
      {
        id: 'mcp-worker-desc',
        from: [
          "    name: 'external_worker_run',",
          "    description: 'Delegate a local-codebase task to a Direct-API or Native OpenAI Codex external subagent (子智能体 (Powertools)). Always pass the absolute project cwd on launch or follow-up. For parallel workers, launch each with waitMs: 0 (or async: true) so workers start even when Antigravity dispatches MCP calls serially. After launching them all, pass each returned sessionId with waitOnly: true to await its result, or add waitMs: 0 for a status check. Ordinary calls default to a 120s wait (max 150s). Background workers have a 30-minute default execution timeout (max 60 min). Codex checks stdout, stderr, and rollout-file activity with a 15-minute inactivity watchdog by default. Use idleTimeoutMs to override it. Pass sessionId with a new prompt after completion to continue the session with full history. Permissions respect the user configured ceiling.',"
        ].join('\n'),
        to: [
          "    name: 'external_worker_run',",
          "    description: 'Delegate ONLY complex core business logic, deep multi-file refactors (>=4 tightly coupled core files), or high-difficulty algorithm/concurrency implementation to a Direct-API or Native OpenAI Codex external subagent (子智能体 (Powertools)). Keep requirement breakdown, codebase search/reading, architecture/interface/type design, config edits, utilities, boilerplate, docs, reviews, and small fixes on the parent agent. Send ONLY a compact structured Task Brief (goal, exact file paths/edit points, finalized contracts/edge cases, minimal anchor snippets, do-not-touch boundaries, 1 narrow verify command) — never dump parent thinking traces or conversation history. Batch related edits into one call instead of splitting small tasks; prefer ephemeral: true and reasoningEffort: \"low\" for Codex (medium only for hard algorithms/deep refactors); cap re-delegation retries at <= 1 (parent fixes small deviations directly). Always pass the absolute project cwd on launch or follow-up. Ordinary calls default to a 120s wait (max 150s); when stillRunning: true, call external_worker_run({ sessionId, waitOnly: true }) with the default long wait (avoid tight waitMs: 0 polling loops). Background workers have a 30-minute default execution timeout (max 60 min) and a 15-minute Codex inactivity watchdog. Permissions respect the user configured ceiling.',"
        ].join('\n')
      },
      {
        id: 'mcp-waitms-desc',
        from: [
          '        waitMs: {',
          "          type: 'integer',",
          '          description: \'Per-call wait in milliseconds (default 120000, positive values clamped to 50..150000). Set 0 to launch or check status immediately, yielding { status: "running", stillRunning: true, sessionId } if the worker is active.\'',
          '        },'
        ].join('\n'),
        to: [
          '        waitMs: {',
          "          type: 'integer',",
          "          description: 'Per-call wait in milliseconds (default 120000, positive values clamped to 50..150000). Keep the default long wait when awaiting workers; avoid tight waitMs: 0 polling loops.'",
          '        },'
        ].join('\n')
      },
      {
        id: 'mcp-disk-poll',
        from: '    const pollIntervalMs = Math.min(250, Math.max(20, Math.floor(waitMs / 4)));',
        to: '    const pollIntervalMs = Math.min(2000, Math.max(250, Math.floor(waitMs / 20)));'
      }
    ]
  },
  {
    relPath: 'lib/external-agent.mjs',
    hunks: [
      {
        id: 'agent-limits-and-poll',
        from: [
          'const DEFAULT_MAX_STEPS = 12;',
          'const HARD_MAX_STEPS = 32;',
          'const DEFAULT_EXEC_TIMEOUT_MS = 60_000;',
          'const MAX_EXEC_TIMEOUT_MS = 120_000;',
          'export const DEFAULT_WORKER_TIMEOUT_MS = 1_800_000;',
          'export const MAX_WORKER_TIMEOUT_MS = 3_600_000;',
          'const DEFAULT_COOLDOWN_MS = 60_000;',
          'const DEFAULT_FIRST_BYTE_TIMEOUT_MS = 300_000;',
          'const DEFAULT_TURN_IDLE_TIMEOUT_MS = 180_000;',
          'const MAX_LLM_TURN_RETRIES = 2;',
          'const MAX_RETRY_AFTER_MS = 60_000;',
          'const STREAM_PERSIST_INTERVAL_MS = 600;',
          'const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504, 520, 522, 524, 529]);',
          'const RETRYABLE_PROVIDER_CODES = new Set([',
          "  'server_error', 'overloaded_error', 'rate_limit_exceeded', 'internal_error', 'service_unavailable'",
          ']);',
          'const TRANSIENT_TRANSPORT_RE = /\\b(?:ECONNRESET|ETIMEDOUT|EPIPE|UND_ERR_[A-Z0-9_]+|fetch failed|socket hang up|premature close|network error|timed out)\\b/i;',
          "const INTERRUPTED_TOOL_ERROR = 'Tool execution interrupted before completion';",
          'const EWMA_ALPHA = 0.3;',
          'const ABORT_POLL_MS = 250;'
        ].join('\n'),
        to: [
          'const DEFAULT_MAX_STEPS = 8;',
          'const HARD_MAX_STEPS = 16;',
          'const DEFAULT_EXEC_TIMEOUT_MS = 60_000;',
          'const MAX_EXEC_TIMEOUT_MS = 120_000;',
          'export const DEFAULT_WORKER_TIMEOUT_MS = 1_800_000;',
          'export const MAX_WORKER_TIMEOUT_MS = 3_600_000;',
          'const DEFAULT_COOLDOWN_MS = 60_000;',
          'const DEFAULT_FIRST_BYTE_TIMEOUT_MS = 300_000;',
          'const DEFAULT_TURN_IDLE_TIMEOUT_MS = 180_000;',
          'const MAX_LLM_TURN_RETRIES = 1;',
          'const MAX_RETRY_AFTER_MS = 60_000;',
          'const STREAM_PERSIST_INTERVAL_MS = 600;',
          'const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504, 520, 522, 524, 529]);',
          'const RETRYABLE_PROVIDER_CODES = new Set([',
          "  'server_error', 'overloaded_error', 'rate_limit_exceeded', 'internal_error', 'service_unavailable'",
          ']);',
          'const TRANSIENT_TRANSPORT_RE = /\\b(?:ECONNRESET|ETIMEDOUT|EPIPE|UND_ERR_[A-Z0-9_]+|fetch failed|socket hang up|premature close|network error|timed out)\\b/i;',
          "const INTERRUPTED_TOOL_ERROR = 'Tool execution interrupted before completion';",
          'const EWMA_ALPHA = 0.3;',
          'const ABORT_POLL_MS = 1500;'
        ].join('\n')
      },
      {
        id: 'agent-direct-system-prompt',
        from: [
          '  const systemPrompt = [',
          '    `You are acting as an external subagent (${role}) working inside workspace: ${realRoot}.`,',
          '    `Effective permission tier: ${effectivePermission}. Available workspace tools: ${toolListSummary}.`,',
          "    'If your model provider exposes a built-in web search tool alongside these local workspace tools, you may use it for up-to-date external information; if web search is unavailable or unsupported, state that clearly rather than fabricating search results.',",
          "    'Never attempt to access paths outside the workspace root.',",
          "    'Prefer targeted file reads (startLine/endLine) and search/glob before editing.',",
          "    'When finished, respond clearly and concisely with findings, changes made, and verification notes.'",
          "  ].join('\\n');"
        ].join('\n'),
        to: [
          '  const systemPrompt = [',
          '    `You are acting as a lean implementation subagent (${role}) working inside workspace: ${realRoot}.`,',
          '    `Effective permission tier: ${effectivePermission}. Available workspace tools: ${toolListSummary}.`,',
          "    'Never attempt to access paths outside the workspace root.',",
          "    'Follow the Task Brief strictly: read ONLY explicitly named target files/line ranges; do NOT scan unrelated directories or refactor out-of-scope modules.',",
          "    'Run only the single narrow verification command requested in the brief (at most 1 fix attempt on failure, then stop and return the error summary).',",
          "    'When finished, respond in 3-6 concise bullet lines listing modified files and verification status only.'",
          "  ].join('\\n');"
        ].join('\n')
      },
      {
        id: 'agent-codex-worker-low-effort',
        from: [
          "  const cleanRequestedEffort = typeof reasoningEffort === 'string' ? reasoningEffort.trim() : '';",
          '  if (cleanRequestedEffort && !isValidReasoningEffort(cleanRequestedEffort)) {',
          "    throw makeCodedError('invalid-reasoning-effort', `Invalid reasoning effort: ${cleanRequestedEffort}`);",
          '  }',
          "  const effectiveEffort = cleanRequestedEffort || (typeof resumeSession?.reasoningEffort === 'string' ? resumeSession.reasoningEffort.trim() : '');",
          '',
          '  const effectiveCatalogModel = cliModel || codexInfo.defaultModel;',
          '  const catalogMatch = findCodexCatalogModel(codexInfo.models, effectiveCatalogModel);'
        ].join('\n'),
        to: [
          "  const cleanRequestedEffort = typeof reasoningEffort === 'string' ? reasoningEffort.trim() : '';",
          '  if (cleanRequestedEffort && !isValidReasoningEffort(cleanRequestedEffort)) {',
          "    throw makeCodedError('invalid-reasoning-effort', `Invalid reasoning effort: ${cleanRequestedEffort}`);",
          '  }',
          '',
          '  const effectiveCatalogModel = cliModel || codexInfo.defaultModel;',
          '  const catalogMatch = findCodexCatalogModel(codexInfo.models, effectiveCatalogModel);',
          '  const supportedEfforts = Array.isArray(catalogMatch?.supportedReasoningEfforts)',
          '    ? catalogMatch.supportedReasoningEfforts',
          '    : [];',
          "  const defaultLeanEffort = (!supportedEfforts.length || supportedEfforts.includes('low')) ? 'low' : '';",
          '  const effectiveEffort = cleanRequestedEffort',
          "    || (typeof resumeSession?.reasoningEffort === 'string' ? resumeSession.reasoningEffort.trim() : '')",
          '    || defaultLeanEffort;'
        ].join('\n')
      },
      {
        id: 'agent-ask-signature',
        from: [
          '  async function ask({',
          "    target = '',",
          '    prompt,',
          "    systemPrompt = '',",
          "    reasoningEffort = '',",
          "    serviceTier = '',",
          '    images = [],',
          '    ephemeral = false,',
          '    contextWindow,',
          '    maxTokens,',
          '    timeoutMs = 120_000,',
          '    enableProviderWebSearch = true,',
          '    signal,',
          '    ignoreDisabled = false,',
          '    ignoreCooldown = false',
          '  } = {}) {',
          '    const settings = readExternalSubagentSettings(dataDir);',
          '    if (!ignoreDisabled && !isFeatureEnabled(settings)) {',
          '      return makeDisabledResponse();',
          '    }',
          "    if (typeof prompt !== 'string' || !prompt.trim()) {",
          "      return { ok: false, code: 'prompt-required', error: 'Prompt must be a non-empty string' };",
          '    }',
          '',
          '    let parsed;',
          '    try {',
          '      parsed = resolveTargetOrDefault(target, settings);',
          '    } catch (err) {',
          "      return { ok: false, code: err.code || 'invalid-target', error: err.message };",
          '    }',
          '',
          '    const key = parsed.canonical;',
          '    const requestedServiceTier = normalizeOptionalServiceTier(serviceTier);',
          '    if (requestedServiceTier === null) {',
          "      return { ok: false, code: 'invalid-service-tier', target: key, error: 'Invalid Codex service tier' };",
          '    }',
          '    const isEphemeral = normalizeOptionalEphemeral(ephemeral);'
        ].join('\n'),
        to: [
          '  async function ask({',
          "    target = '',",
          '    prompt,',
          "    systemPrompt = '',",
          "    reasoningEffort = '',",
          "    serviceTier = '',",
          '    images = [],',
          '    ephemeral,',
          '    contextWindow,',
          '    maxTokens,',
          '    timeoutMs = 120_000,',
          '    enableProviderWebSearch = true,',
          '    signal,',
          '    ignoreDisabled = false,',
          '    ignoreCooldown = false',
          '  } = {}) {',
          '    const settings = readExternalSubagentSettings(dataDir);',
          '    if (!ignoreDisabled && !isFeatureEnabled(settings)) {',
          '      return makeDisabledResponse();',
          '    }',
          "    if (typeof prompt !== 'string' || !prompt.trim()) {",
          "      return { ok: false, code: 'prompt-required', error: 'Prompt must be a non-empty string' };",
          '    }',
          '',
          '    let parsed;',
          '    try {',
          '      parsed = resolveTargetOrDefault(target, settings);',
          '    } catch (err) {',
          "      return { ok: false, code: err.code || 'invalid-target', error: err.message };",
          '    }',
          '',
          '    const key = parsed.canonical;',
          '    const requestedServiceTier = normalizeOptionalServiceTier(serviceTier);',
          '    if (requestedServiceTier === null) {',
          "      return { ok: false, code: 'invalid-service-tier', target: key, error: 'Invalid Codex service tier' };",
          '    }',
          '    const isEphemeral = normalizeOptionalEphemeral(ephemeral === undefined ? false : ephemeral);'
        ].join('\n')
      },
      {
        id: 'agent-ask-codex-lean',
        from: [
          '        const effectiveServiceTier = requestedServiceTier || settings.externalCodexServiceTier;',
          "        const cliModel = parsed.isDefault ? '' : parsed.model;",
          "        const displayModel = parsed.isDefault ? (codexInfo.defaultModel || 'Codex') : parsed.model;",
          "        const combinedPrompt = (typeof systemPrompt === 'string' && systemPrompt.trim())",
          '          ? `${systemPrompt.trim()}\\n\\n${prompt}`',
          '          : prompt;',
          '        const res = await runCodexExecFn({',
          '          binPath: codexInfo.path,',
          '          fromPath: Boolean(codexInfo.fromPath),',
          '          prompt: combinedPrompt,',
          '          cwd: process.cwd(),',
          "          permission: 'read-only',",
          '          model: cliModel,',
          "          reasoningEffort: rawEffort || '',",
          '          serviceTier: effectiveServiceTier,',
          '          images: imageCheck.images,',
          '          ephemeral: isEphemeral,',
          '          timeoutMs,',
          '          signal,',
          '          home,',
          '          env,',
          '          now',
          '        });',
          '        const durationMs = Math.max(0, now() - startedAt);',
          '        const effectiveCatalogModel = cliModel || codexInfo.defaultModel;',
          '        const catalogMatch = findCodexCatalogModel(codexInfo.models, effectiveCatalogModel);'
        ].join('\n'),
        to: [
          '        const effectiveServiceTier = requestedServiceTier || settings.externalCodexServiceTier;',
          "        const cliModel = parsed.isDefault ? '' : parsed.model;",
          "        const displayModel = parsed.isDefault ? (codexInfo.defaultModel || 'Codex') : parsed.model;",
          '        const effectiveCatalogModel = cliModel || codexInfo.defaultModel;',
          '        const catalogMatch = findCodexCatalogModel(codexInfo.models, effectiveCatalogModel);',
          '        const supportedEfforts = Array.isArray(catalogMatch?.supportedReasoningEfforts)',
          '          ? catalogMatch.supportedReasoningEfforts',
          '          : [];',
          "        const defaultAskEffort = (!supportedEfforts.length || supportedEfforts.includes('low')) ? 'low' : '';",
          '        const codexAskEffort = rawEffort || defaultAskEffort;',
          '        const codexAskEphemeral = ephemeral === undefined ? true : isEphemeral;',
          "        const combinedPrompt = (typeof systemPrompt === 'string' && systemPrompt.trim())",
          '          ? `${systemPrompt.trim()}\\n\\n${prompt}`',
          '          : prompt;',
          '        const res = await runCodexExecFn({',
          '          binPath: codexInfo.path,',
          '          fromPath: Boolean(codexInfo.fromPath),',
          '          prompt: combinedPrompt,',
          '          cwd: process.cwd(),',
          "          permission: 'read-only',",
          '          model: cliModel,',
          '          reasoningEffort: codexAskEffort,',
          '          serviceTier: effectiveServiceTier,',
          '          images: imageCheck.images,',
          '          ephemeral: codexAskEphemeral,',
          '          timeoutMs,',
          '          signal,',
          '          home,',
          '          env,',
          '          now',
          '        });',
          '        const durationMs = Math.max(0, now() - startedAt);'
        ].join('\n')
      }
    ]
  },
  {
    relPath: 'lib/codex-bridge.mjs',
    hunks: [
      {
        id: 'bridge-rollout-throttle',
        from: 'const ROLLOUT_SCAN_THROTTLE_MS = 250;',
        to: 'const ROLLOUT_SCAN_THROTTLE_MS = 2000;'
      },
      {
        id: 'bridge-read-mcp-helper',
        from: [
          '  return result;',
          '}',
          '',
          'export function readCodexDesktopEnabledEfforts({'
        ].join('\n'),
        to: [
          '  return result;',
          '}',
          '',
          'function readConfiguredCodexMcpServers({',
          '  codexHome,',
          '  home = homedir(),',
          '  env = process.env,',
          '  existsFn = existsSync,',
          '  readFileFn = readFileSync',
          '} = {}) {',
          "  const baseDir = (typeof codexHome === 'string' && codexHome.trim())",
          '    ? codexHome.trim()',
          '    : resolveCodexHome({ home, env });',
          "  const configPath = join(baseDir, 'config.toml');",
          '  if (!safeExists(existsFn, configPath)) return [];',
          '',
          "  let content = '';",
          '  try {',
          "    content = String(readFileFn(configPath, 'utf8') || '');",
          '  } catch {',
          '    return [];',
          '  }',
          '',
          '  const names = new Set();',
          '  for (const rawLine of content.split(/\\r?\\n/)) {',
          '    const line = rawLine.trim();',
          '    const match = /^\\[mcp_servers\\.([A-Za-z0-9_-]+)\\]$/.exec(line);',
          '    if (match) names.add(match[1]);',
          '  }',
          '  return [...names];',
          '}',
          '',
          'export function readCodexDesktopEnabledEfforts({'
        ].join('\n')
      },
      {
        id: 'bridge-lean-runtime-args',
        from: [
          "  const winSandboxArgs = platform === 'win32' ? ['-c', 'windows.sandbox=\"unelevated\"'] : [];",
          "  const imageArgs = cleanImages.flatMap(img => ['--image', img]);",
          "  const ephemeralArgs = isEphemeral ? ['--ephemeral'] : [];",
          '  const args = cleanSessionId',
          '    ? [',
          "        'exec', 'resume', '--json', '--skip-git-repo-check',",
          '        ...ephemeralArgs,',
          "        '-c', `sandbox_mode=\"${sandboxMode}\"`,",
          '        ...winSandboxArgs,',
          "        ...(cleanModel ? ['-m', cleanModel] : []),",
          "        ...(cleanEffort ? ['-c', `model_reasoning_effort=\"${cleanEffort}\"`] : []),",
          "        ...(cleanServiceTier ? ['-c', `service_tier=\"${cleanServiceTier}\"`] : []),",
          '        ...imageArgs,',
          '        cleanSessionId,',
          "        '-'",
          '      ]',
          '    : [',
          "        'exec', '--json', '--skip-git-repo-check',",
          '        ...ephemeralArgs,',
          "        '-C', cwd,",
          "        '-s', sandboxMode,",
          '        ...winSandboxArgs,',
          "        ...(cleanModel ? ['-m', cleanModel] : []),",
          "        ...(cleanEffort ? ['-c', `model_reasoning_effort=\"${cleanEffort}\"`] : []),",
          "        ...(cleanServiceTier ? ['-c', `service_tier=\"${cleanServiceTier}\"`] : []),",
          '        ...imageArgs,',
          "        '-'",
          '      ];'
        ].join('\n'),
        to: [
          "  const winSandboxArgs = platform === 'win32' ? ['-c', 'windows.sandbox=\"unelevated\"'] : [];",
          "  const fullRuntime = env?.AGY_CODEX_FULL_RUNTIME === '1';",
          '  const configuredMcpServers = fullRuntime ? [] : readConfiguredCodexMcpServers({ codexHome, home, env });',
          '  const leanRuntimeArgs = fullRuntime',
          '    ? []',
          '    : [',
          "        '--disable', 'memories',",
          "        '--disable', 'plugins',",
          "        '--disable', 'apps',",
          "        '--disable', 'browser_use',",
          "        '-c', 'memories.use_memories=false',",
          "        '-c', 'memories.generate_memories=false',",
          "        ...configuredMcpServers.flatMap(name => ['-c', `mcp_servers.${name}.enabled=false`])",
          '      ];',
          "  const imageArgs = cleanImages.flatMap(img => ['--image', img]);",
          "  const ephemeralArgs = isEphemeral ? ['--ephemeral'] : [];",
          '  const args = cleanSessionId',
          '    ? [',
          "        'exec', 'resume', '--json', '--skip-git-repo-check',",
          '        ...ephemeralArgs,',
          '        ...leanRuntimeArgs,',
          "        '-c', `sandbox_mode=\"${sandboxMode}\"`,",
          '        ...winSandboxArgs,',
          "        ...(cleanModel ? ['-m', cleanModel] : []),",
          "        ...(cleanEffort ? ['-c', `model_reasoning_effort=\"${cleanEffort}\"`] : []),",
          "        ...(cleanServiceTier ? ['-c', `service_tier=\"${cleanServiceTier}\"`] : []),",
          '        ...imageArgs,',
          '        cleanSessionId,',
          "        '-'",
          '      ]',
          '    : [',
          "        'exec', '--json', '--skip-git-repo-check',",
          '        ...ephemeralArgs,',
          '        ...leanRuntimeArgs,',
          "        '-C', cwd,",
          "        '-s', sandboxMode,",
          '        ...winSandboxArgs,',
          "        ...(cleanModel ? ['-m', cleanModel] : []),",
          "        ...(cleanEffort ? ['-c', `model_reasoning_effort=\"${cleanEffort}\"`] : []),",
          "        ...(cleanServiceTier ? ['-c', `service_tier=\"${cleanServiceTier}\"`] : []),",
          '        ...imageArgs,',
          "        '-'",
          '      ];'
        ].join('\n')
      }
    ]
  }
];

function resolvePowertoolsPaths(home = homedir()) {
  const root = resolve(home);
  return {
    pluginDir: join(root, '.gemini', 'config', 'plugins', 'agy-powertools'),
    dataDir: join(root, '.gemini', 'antigravity', 'plugin_data', 'agy-powertools'),
    backupDir: join(root, '.gemini', 'antigravity', 'plugin_data', 'agy-powertools', 'lean-delegator-backup')
  };
}

function applyHunksToContent(rawText, hunks) {
  const eol = detectEol(rawText);
  let text = normalizeLf(rawText);
  let appliedCount = 0;
  let alreadyPatchedCount = 0;
  const missing = [];

  for (const hunk of hunks) {
    if (text.includes(hunk.to)) {
      alreadyPatchedCount += 1;
      continue;
    }
    const idx = text.indexOf(hunk.from);
    if (idx === -1) {
      missing.push(hunk.id);
      continue;
    }
    if (text.indexOf(hunk.from, idx + 1) !== -1) {
      throw new Error(`Ambiguous match for hunk "${hunk.id}"`);
    }
    text = text.slice(0, idx) + hunk.to + text.slice(idx + hunk.from.length);
    appliedCount += 1;
  }

  return {
    content: restoreEol(text, eol),
    appliedCount,
    alreadyPatchedCount,
    missing
  };
}

export function inspectPowertoolsStatus({ home = homedir() } = {}) {
  const paths = resolvePowertoolsPaths(home);
  if (!existsSync(paths.pluginDir)) {
    return { installed: false, pluginDir: paths.pluginDir };
  }
  const receiptPath = join(paths.pluginDir, '.agy-install.json');
  const backupManifestPath = join(paths.backupDir, 'manifest.json');
  const fileStates = [];
  for (const spec of PATCH_SPECS) {
    const abs = join(paths.pluginDir, spec.relPath);
    if (!existsSync(abs)) {
      fileStates.push({ path: spec.relPath, status: 'missing' });
      continue;
    }
    const res = applyHunksToContent(readFileSync(abs, 'utf8'), spec.hunks);
    const status = res.missing.length > 0
      ? `incompatible (${res.missing.join(', ')})`
      : (res.appliedCount === 0 ? 'patched' : (res.alreadyPatchedCount === 0 ? 'unpatched' : 'partial'));
    fileStates.push({ path: spec.relPath, status });
  }
  return {
    installed: true,
    pluginDir: paths.pluginDir,
    hasReceipt: existsSync(receiptPath),
    hasBackup: existsSync(backupManifestPath),
    fileStates
  };
}

export function applyPowertoolsPatch({ home = homedir(), dryRun = false } = {}) {
  const paths = resolvePowertoolsPaths(home);
  if (!existsSync(paths.pluginDir)) {
    return { ok: false, skipped: true, reason: `agy-powertools not found at ${paths.pluginDir}` };
  }

  const receiptPath = join(paths.pluginDir, '.agy-install.json');
  const hasReceipt = existsSync(receiptPath);
  const prepared = [];

  for (const spec of PATCH_SPECS) {
    const abs = join(paths.pluginDir, spec.relPath);
    if (!existsSync(abs)) {
      throw new Error(`Missing target file in agy-powertools: ${spec.relPath}`);
    }
    const raw = readFileSync(abs, 'utf8');
    const res = applyHunksToContent(raw, spec.hunks);
    if (res.missing.length > 0) {
      throw new Error(
        `Incompatible agy-powertools version for ${spec.relPath}; unmatched hunk(s): ${res.missing.join(', ')}`
      );
    }
    prepared.push({ relPath: spec.relPath, abs, ...res });
  }

  const skillBytes = readFileSync(LEAN_SKILL_SRC);
  const newSkillHash = sha256(skillBytes);

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      pluginDir: paths.pluginDir,
      files: prepared.map(p => ({ path: p.relPath, applied: p.appliedCount, alreadyPatched: p.alreadyPatchedCount })),
      newSkillHash
    };
  }

  // Backup originals once before first mutation
  const backupManifestPath = join(paths.backupDir, 'manifest.json');
  const liveSkillPath = join(paths.pluginDir, 'skills', 'external-subagent', 'SKILL.md');
  if (!existsSync(backupManifestPath)) {
    mkdirSync(paths.backupDir, { recursive: true });
    const receiptBefore = hasReceipt ? JSON.parse(readFileSync(receiptPath, 'utf8')) : null;
    const oldOptSkillHash = receiptBefore?.optionalFiles?.find(f => f.path === 'skills/external-subagent/SKILL.md')?.sha256 || '';
    const backedUp = [];
    for (const p of prepared) {
      const dst = join(paths.backupDir, p.relPath);
      mkdirSync(dirname(dst), { recursive: true });
      copyFileSync(p.abs, dst);
      backedUp.push(p.relPath);
    }
    if (hasReceipt) {
      copyFileSync(receiptPath, join(paths.backupDir, '.agy-install.json'));
      backedUp.push('.agy-install.json');
    }
    let liveSkillBackedUp = false;
    if (existsSync(liveSkillPath)) {
      const dst = join(paths.backupDir, 'skills', 'external-subagent', 'SKILL.md');
      mkdirSync(dirname(dst), { recursive: true });
      copyFileSync(liveSkillPath, dst);
      liveSkillBackedUp = true;
    }
    writeFileSync(
      backupManifestPath,
      JSON.stringify({
        createdAt: new Date().toISOString(),
        backedUp,
        liveSkillBackedUp,
        oldOptionalSkillHash: oldOptSkillHash,
        newOptionalSkillHash: newSkillHash
      }, null, 2) + '\n',
      { mode: 0o600 }
    );
  }

  // Write patched JS files
  for (const p of prepared) {
    if (p.appliedCount > 0) {
      writeFileSync(p.abs, p.content, 'utf8');
    }
  }

  // Write optional-components cache for skills/external-subagent/SKILL.md
  const optDir = join(paths.dataDir, 'optional-components');
  mkdirSync(optDir, { recursive: true });
  const optTarget = join(optDir, newSkillHash);
  writeFileSync(optTarget, skillBytes, { mode: 0o600 });
  try { chmodSync(optTarget, 0o600); } catch {}

  // Update live skill if externalSubagents is already enabled on disk
  if (existsSync(liveSkillPath)) {
    writeFileSync(liveSkillPath, skillBytes, { mode: 0o644 });
  }

  // Sync .agy-install.json SHA-256 entries & verify integrity
  if (hasReceipt) {
    const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
    for (const p of prepared) {
      const entry = receipt.files?.find(f => f.path === p.relPath);
      if (entry) entry.sha256 = sha256(readFileSync(p.abs));
    }
    const optEntry = receipt.optionalFiles?.find(f => f.path === 'skills/external-subagent/SKILL.md');
    if (optEntry) optEntry.sha256 = newSkillHash;
    const activeSkillEntry = receipt.files?.find(f => f.path === 'skills/external-subagent/SKILL.md');
    if (activeSkillEntry) activeSkillEntry.sha256 = newSkillHash;
    writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600 });

    for (const f of receipt.files || []) {
      const filePath = join(paths.pluginDir, f.path);
      if (existsSync(filePath) && sha256(readFileSync(filePath)) !== f.sha256) {
        throw new Error(`Post-patch checksum mismatch for ${f.path}`);
      }
    }
    for (const f of receipt.optionalFiles || []) {
      const cachePath = join(optDir, f.sha256);
      if (existsSync(cachePath) && sha256(readFileSync(cachePath)) !== f.sha256) {
        throw new Error(`Post-patch optional cache checksum mismatch for ${f.path}`);
      }
    }
  }

  return {
    ok: true,
    pluginDir: paths.pluginDir,
    backupDir: paths.backupDir,
    newSkillHash,
    files: prepared.map(p => ({ path: p.relPath, applied: p.appliedCount, alreadyPatched: p.alreadyPatchedCount }))
  };
}

export function rollbackPowertoolsPatch({ home = homedir() } = {}) {
  const paths = resolvePowertoolsPaths(home);
  const backupManifestPath = join(paths.backupDir, 'manifest.json');
  if (!existsSync(backupManifestPath)) {
    return { ok: false, skipped: true, reason: `No backup found at ${backupManifestPath}` };
  }

  const manifest = JSON.parse(readFileSync(backupManifestPath, 'utf8'));
  for (const rel of manifest.backedUp || []) {
    const src = join(paths.backupDir, rel);
    const dst = join(paths.pluginDir, rel);
    if (existsSync(src)) {
      mkdirSync(dirname(dst), { recursive: true });
      copyFileSync(src, dst);
    }
  }

  const liveSkillPath = join(paths.pluginDir, 'skills', 'external-subagent', 'SKILL.md');
  if (manifest.liveSkillBackedUp) {
    const src = join(paths.backupDir, 'skills', 'external-subagent', 'SKILL.md');
    if (existsSync(src)) copyFileSync(src, liveSkillPath);
  }

  if (manifest.newOptionalSkillHash && manifest.newOptionalSkillHash !== manifest.oldOptionalSkillHash) {
    const addedOpt = join(paths.dataDir, 'optional-components', manifest.newOptionalSkillHash);
    if (existsSync(addedOpt)) unlinkSync(addedOpt);
  }

  rmSync(paths.backupDir, { recursive: true, force: true });
  return { ok: true, restored: manifest.backedUp || [], pluginDir: paths.pluginDir };
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
  }
}

if (isMainModule()) {
  const args = process.argv.slice(2);
  let mode = 'status';
  let home = homedir();
  let dryRun = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--apply') mode = 'apply';
    else if (a === '--rollback') mode = 'rollback';
    else if (a === '--status') mode = 'status';
    else if (a === '--dry-run') dryRun = true;
    else if (a === '--home') home = resolve(args[++i]);
    else if (a === '-h' || a === '--help') {
      console.log('Usage: node apply-powertools-patch.mjs [--apply | --rollback | --status] [--dry-run] [--home <dir>]');
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(1);
    }
  }

  try {
    if (mode === 'status') {
      console.log(JSON.stringify(inspectPowertoolsStatus({ home }), null, 2));
    } else if (mode === 'apply') {
      console.log(JSON.stringify(applyPowertoolsPatch({ home, dryRun }), null, 2));
    } else if (mode === 'rollback') {
      console.log(JSON.stringify(rollbackPowertoolsPatch({ home }), null, 2));
    }
  } catch (err) {
    console.error(`[apply-powertools-patch] ${err.message}`);
    process.exit(1);
  }
}
