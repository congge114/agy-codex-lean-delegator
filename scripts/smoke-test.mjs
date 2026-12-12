#!/usr/bin/env node
/**
 * smoke-test.mjs — Zero-API-cost offline verification suite + secret/privacy scanner.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildCodexExecArgs, parseCliArgs, readConfiguredMcpServers } from '../bin/codex-lean-exec.mjs';
import { installAll } from './install.mjs';
import { uninstallAll } from './uninstall.mjs';
import { applyPowertoolsPatch, inspectPowertoolsStatus, rollbackPowertoolsPatch } from '../patches/agy-powertools/apply-powertools-patch.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');
const sha256 = buf => createHash('sha256').update(buf).digest('hex');

const tmp = mkdtempSync(join(tmpdir(), 'agy-codex-lean-test-'));

try {
  // 1. Test codex-lean-exec dynamic MCP detection & safety
  const mockCodexHome = join(tmp, 'codex-home');
  mkdirSync(mockCodexHome, { recursive: true });
  writeFileSync(
    join(mockCodexHome, 'config.toml'),
    [
      'model = "gpt-example"',
      '[mcp_servers.alpha_tool]',
      'command = "node"',
      '[mcp_servers.alpha_tool.env]',
      'FOO = "bar"',
      '[mcp_servers.context7]',
      'command = "npx"'
    ].join('\n')
  );

  const detected = readConfiguredMcpServers({ codexHome: mockCodexHome });
  assert.deepEqual(detected, ['alpha_tool', 'context7']);

  const built = buildCodexExecArgs({
    codexHome: mockCodexHome,
    cwd: tmp,
    keepMcp: ['context7'],
    effort: 'low'
  });
  assert.ok(built.args.includes('--ephemeral'));
  assert.ok(built.args.includes('-s') && built.args.includes('workspace-write'));
  assert.ok(built.args.includes('mcp_servers.alpha_tool.enabled=false'));
  assert.ok(!built.args.includes('mcp_servers.context7.enabled=false'));
  assert.ok(built.args.includes('model_reasoning_effort="low"'));
  assert.deepEqual(built.mcpDisabled, ['alpha_tool']);
  assert.deepEqual(built.mcpKept, ['context7']);

  // Empty/non-existent codexHome must NOT pass mcp_servers overrides
  const emptyBuilt = buildCodexExecArgs({
    codexHome: join(tmp, 'missing-codex-home'),
    cwd: tmp
  });
  assert.ok(!emptyBuilt.args.some(a => a.includes('mcp_servers.')));

  // Full-runtime escape hatch
  const fullBuilt = buildCodexExecArgs({
    codexHome: mockCodexHome,
    cwd: tmp,
    fullRuntime: true
  });
  assert.ok(!fullBuilt.args.includes('--disable'));

  // CLI arg parser
  const parsed = parseCliArgs(['--effort', 'medium', '--keep-mcp', 'context7', '--dry-run'], {});
  assert.equal(parsed.effort, 'medium');
  assert.deepEqual(parsed.keepMcp, ['context7']);
  assert.equal(parsed.dryRun, true);
  console.log('PASS [1/4] codex-lean-exec argument & config.toml tests');

  // 2. Test install + uninstall round-trip with pre-existing configs
  const sandboxHome = join(tmp, 'home-existing');
  const prevSkillPath = join(sandboxHome, '.gemini', 'skills', 'codex-delegator', 'SKILL.md');
  const prevAgentsPath = join(sandboxHome, '.codex', 'AGENTS.md');
  mkdirSync(dirname(prevSkillPath), { recursive: true });
  mkdirSync(dirname(prevAgentsPath), { recursive: true });
  writeFileSync(prevSkillPath, '# original skill\n');
  writeFileSync(prevAgentsPath, '# original agents\n');

  const inst1 = installAll({ home: sandboxHome });
  assert.equal(inst1.ok, true);
  assert.match(readFileSync(prevSkillPath, 'utf8'), /Balanced Lean Delegation SOP/);
  assert.match(readFileSync(prevAgentsPath, 'utf8'), /Lean Worker Mode/);

  // Re-running install must not clobber original backup
  installAll({ home: sandboxHome });
  const uninst1 = uninstallAll({ home: sandboxHome });
  assert.equal(uninst1.ok, true);
  assert.equal(readFileSync(prevSkillPath, 'utf8'), '# original skill\n');
  assert.equal(readFileSync(prevAgentsPath, 'utf8'), '# original agents\n');
  console.log('PASS [2/4] install/uninstall backup & exact restore tests');

  // 3. Test agy-powertools patcher apply -> idempotent re-apply -> rollback in sandbox
  const ptHome = join(tmp, 'home-pt');
  const ptDir = join(ptHome, '.gemini', 'config', 'plugins', 'agy-powertools');
  const ptData = join(ptHome, '.gemini', 'antigravity', 'plugin_data', 'agy-powertools');
  mkdirSync(join(ptDir, 'scripts'), { recursive: true });
  mkdirSync(join(ptDir, 'lib'), { recursive: true });
  mkdirSync(join(ptData, 'optional-components'), { recursive: true });

  const mcpOrig = [
    "const STILL_RUNNING_MESSAGE = 'Worker is still running in the background. Call external_worker_run({ sessionId, waitOnly: true }) to continue waiting without restarting.';",
    "const LIST_WORKERS_WAIT_HINT = 'Active workers continue running in the background across MCP calls. Call external_worker_run({ sessionId, waitOnly: true }) to continue waiting for any active worker without restarting it.';",
    "    name: 'external_ask',",
    "    description: 'Send a fast single-turn question, code explanation, or second-opinion request to the user configured Direct-API model or Native OpenAI Codex target (子智能体 (Powertools)). Returns a disabled notice when external subagents are turned off in Settings.',",
    "    name: 'external_worker_run',",
    "    description: 'Delegate a local-codebase task to a Direct-API or Native OpenAI Codex external subagent (子智能体 (Powertools)). Always pass the absolute project cwd on launch or follow-up. For parallel workers, launch each with waitMs: 0 (or async: true) so workers start even when Antigravity dispatches MCP calls serially. After launching them all, pass each returned sessionId with waitOnly: true to await its result, or add waitMs: 0 for a status check. Ordinary calls default to a 120s wait (max 150s). Background workers have a 30-minute default execution timeout (max 60 min). Codex checks stdout, stderr, and rollout-file activity with a 15-minute inactivity watchdog by default. Use idleTimeoutMs to override it. Pass sessionId with a new prompt after completion to continue the session with full history. Permissions respect the user configured ceiling.',",
    '        waitMs: {',
    "          type: 'integer',",
    '          description: \'Per-call wait in milliseconds (default 120000, positive values clamped to 50..150000). Set 0 to launch or check status immediately, yielding { status: "running", stillRunning: true, sessionId } if the worker is active.\'',
    '        },',
    '    const pollIntervalMs = Math.min(250, Math.max(20, Math.floor(waitMs / 4)));'
  ].join('\r\n') + '\r\n';

  const agentOrig = [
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
    'const ABORT_POLL_MS = 250;',
    '  const systemPrompt = [',
    '    `You are acting as an external subagent (${role}) working inside workspace: ${realRoot}.`,',
    '    `Effective permission tier: ${effectivePermission}. Available workspace tools: ${toolListSummary}.`,',
    "    'If your model provider exposes a built-in web search tool alongside these local workspace tools, you may use it for up-to-date external information; if web search is unavailable or unsupported, state that clearly rather than fabricating search results.',",
    "    'Never attempt to access paths outside the workspace root.',",
    "    'Prefer targeted file reads (startLine/endLine) and search/glob before editing.',",
    "    'When finished, respond clearly and concisely with findings, changes made, and verification notes.'",
    "  ].join('\\n');",
    "  const cleanRequestedEffort = typeof reasoningEffort === 'string' ? reasoningEffort.trim() : '';",
    '  if (cleanRequestedEffort && !isValidReasoningEffort(cleanRequestedEffort)) {',
    "    throw makeCodedError('invalid-reasoning-effort', `Invalid reasoning effort: ${cleanRequestedEffort}`);",
    '  }',
    "  const effectiveEffort = cleanRequestedEffort || (typeof resumeSession?.reasoningEffort === 'string' ? resumeSession.reasoningEffort.trim() : '');",
    '',
    '  const effectiveCatalogModel = cliModel || codexInfo.defaultModel;',
    '  const catalogMatch = findCodexCatalogModel(codexInfo.models, effectiveCatalogModel);',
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
    '    const isEphemeral = normalizeOptionalEphemeral(ephemeral);',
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
  ].join('\r\n') + '\r\n';

  const bridgeOrig = [
    'const ROLLOUT_SCAN_THROTTLE_MS = 250;',
    '  return result;',
    '}',
    '',
    'export function readCodexDesktopEnabledEfforts({',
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
  ].join('\r\n') + '\r\n';

  writeFileSync(join(ptDir, 'scripts', 'external-agent-mcp.mjs'), mcpOrig);
  writeFileSync(join(ptDir, 'lib', 'external-agent.mjs'), agentOrig);
  writeFileSync(join(ptDir, 'lib', 'codex-bridge.mjs'), bridgeOrig);
  const oldOptContent = Buffer.from('# old external-subagent skill\n');
  const oldOptHash = sha256(oldOptContent);
  writeFileSync(join(ptData, 'optional-components', oldOptHash), oldOptContent);
  const origReceipt = {
    id: 'agy-powertools',
    version: '2.19.19',
    files: [
      { path: 'scripts/external-agent-mcp.mjs', sha256: sha256(Buffer.from(mcpOrig)) },
      { path: 'lib/external-agent.mjs', sha256: sha256(Buffer.from(agentOrig)) },
      { path: 'lib/codex-bridge.mjs', sha256: sha256(Buffer.from(bridgeOrig)) }
    ],
    optionalFiles: [
      { path: 'skills/external-subagent/SKILL.md', sha256: oldOptHash }
    ]
  };
  writeFileSync(join(ptDir, '.agy-install.json'), JSON.stringify(origReceipt, null, 2) + '\n');

  const applied = applyPowertoolsPatch({ home: ptHome });
  assert.equal(applied.ok, true);
  // Preserve CRLF
  assert.ok(readFileSync(join(ptDir, 'lib', 'codex-bridge.mjs'), 'utf8').includes('\r\n'));
  // Idempotent re-apply
  const reapplied = applyPowertoolsPatch({ home: ptHome });
  assert.equal(reapplied.ok, true);
  assert.ok(reapplied.files.every(f => f.applied === 0));
  const status = inspectPowertoolsStatus({ home: ptHome });
  assert.ok(status.fileStates.every(s => s.status === 'patched'));

  const rolled = rollbackPowertoolsPatch({ home: ptHome });
  assert.equal(rolled.ok, true);
  assert.equal(readFileSync(join(ptDir, 'scripts', 'external-agent-mcp.mjs'), 'utf8'), mcpOrig);
  assert.equal(readFileSync(join(ptDir, 'lib', 'external-agent.mjs'), 'utf8'), agentOrig);
  assert.equal(readFileSync(join(ptDir, 'lib', 'codex-bridge.mjs'), 'utf8'), bridgeOrig);
  console.log('PASS [3/4] agy-powertools patch apply, idempotency, CRLF preservation, and rollback tests');

  // 4. Privacy / secret leak scanner across entire repository
  const forbiddenPatterns = [
    { label: 'macOS user home path', re: /\/Users\/[A-Za-z0-9._-]+/ },
    { label: 'Windows user home path', re: /C:\\Users\\[A-Za-z0-9._-]+/i },
    { label: 'API secret key', re: /\bsk-[A-Za-z0-9]{16,}\b/ },
    { label: 'Email address', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/ }
  ];

  const violations = [];
  function walk(dir) {
    for (const entry of readdirSync(dir)) {
      if (entry === '.git' || entry === 'node_modules') continue;
      const full = join(dir, entry);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
      } else {
        const rel = relative(REPO_ROOT, full);
        if (rel === 'scripts/smoke-test.mjs') continue;
        const text = readFileSync(full, 'utf8');
        for (const p of forbiddenPatterns) {
          const m = p.re.exec(text);
          if (m) violations.push(`${rel}: matched ${p.label} (${m[0]})`);
        }
      }
    }
  }
  walk(REPO_ROOT);
  assert.deepEqual(violations, [], `Privacy/secret scan failed:\n${violations.join('\n')}`);
  console.log('PASS [4/4] Privacy & secret leak scan clean (0 violations)');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
