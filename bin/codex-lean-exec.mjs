#!/usr/bin/env node
/**
 * codex-lean-exec.mjs
 *
 * Portable, zero-dependency launcher for `codex exec` tuned for
 * High-Antigravity / Low-Codex token allocation:
 *   - Uses `--ephemeral` by default (no disk rollout persistence)
 *   - Uses `-s workspace-write` (replaces deprecated `--full-auto`)
 *   - Disables high-overhead background features (`memories`, `plugins`, `apps`, `browser_use`)
 *   - Dynamically inspects `$CODEX_HOME/config.toml` and disables ONLY MCP servers
 *     that actually exist on this machine (avoiding Codex TOML transport errors)
 *   - Defaults reasoning effort to `low` (override with `--effort medium` for hard tasks)
 *
 * Set `AGY_CODEX_FULL_RUNTIME=1` or pass `--full-runtime` to keep full plugins/MCPs.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SAFE_IDENT_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SAFE_EFFORT_RE = /^[A-Za-z0-9_-]{1,32}$/;
const SAFE_MODEL_RE = /^[A-Za-z0-9._:/-]{1,128}$/;
const ALLOWED_SANDBOXES = new Set(['read-only', 'workspace-write', 'danger-full-access']);

export function resolveCodexHome({ codexHome = '', home = homedir(), env = process.env } = {}) {
  const raw = (codexHome || env?.CODEX_HOME || '').trim();
  if (raw) return resolve(raw);
  return join(home, '.codex');
}

export function readConfiguredMcpServers({
  codexHome = '',
  home = homedir(),
  env = process.env,
  existsFn = existsSync,
  readFileFn = readFileSync
} = {}) {
  const baseDir = resolveCodexHome({ codexHome, home, env });
  const configPath = join(baseDir, 'config.toml');
  if (!existsFn(configPath)) return [];

  let content = '';
  try {
    content = String(readFileFn(configPath, 'utf8') || '');
  } catch {
    return [];
  }

  const names = new Set();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    const match = /^\[mcp_servers\.([A-Za-z0-9_-]+)\]$/.exec(line);
    if (match && SAFE_IDENT_RE.test(match[1])) {
      names.add(match[1]);
    }
  }
  return [...names];
}

export function buildDefaultPrompt(taskFile = '.agy_codex_task.md') {
  return [
    `只阅读当前目录的 ${taskFile} 并严格按其中的精确文件路径与改动点直接修改代码，禁止全仓扫描或读取无关文件；`,
    '完成后仅运行 Verify 中的单条命令（若失败最多精准自修 1 次，仍失败立刻停止并输出错误摘要）；',
    '最终仅用 5 行以内列出改动文件与检查结果。'
  ].join('');
}

export function buildCodexExecArgs({
  taskFile = '.agy_codex_task.md',
  prompt = '',
  cwd = process.cwd(),
  model = '',
  effort = 'low',
  sandbox = 'workspace-write',
  ephemeral = true,
  fullRuntime = false,
  keepMcp = [],
  codexHome = '',
  home = homedir(),
  env = process.env,
  existsFn = existsSync,
  readFileFn = readFileSync
} = {}) {
  if (!ALLOWED_SANDBOXES.has(sandbox)) {
    throw new Error(`Unsupported --sandbox value: ${sandbox}`);
  }
  const cleanEffort = String(effort || '').trim();
  if (cleanEffort && !SAFE_EFFORT_RE.test(cleanEffort)) {
    throw new Error(`Invalid --effort value: ${cleanEffort}`);
  }
  const cleanModel = String(model || '').trim();
  if (cleanModel && !SAFE_MODEL_RE.test(cleanModel)) {
    throw new Error(`Invalid --model value: ${cleanModel}`);
  }

  const keepSet = new Set(
    (Array.isArray(keepMcp) ? keepMcp : [keepMcp])
      .flatMap(v => String(v || '').split(','))
      .map(s => s.trim())
      .filter(Boolean)
  );

  const useFullRuntime = Boolean(fullRuntime || env?.AGY_CODEX_FULL_RUNTIME === '1');
  const configuredMcp = useFullRuntime
    ? []
    : readConfiguredMcpServers({ codexHome, home, env, existsFn, readFileFn });
  const mcpToDisable = configuredMcp.filter(name => !keepSet.has(name));

  const args = ['exec'];
  if (ephemeral) args.push('--ephemeral');
  args.push('-C', resolve(cwd), '-s', sandbox);

  if (!useFullRuntime) {
    args.push(
      '--disable', 'memories',
      '--disable', 'plugins',
      '--disable', 'apps',
      '--disable', 'browser_use',
      '-c', 'memories.use_memories=false',
      '-c', 'memories.generate_memories=false',
      ...mcpToDisable.flatMap(name => ['-c', `mcp_servers.${name}.enabled=false`])
    );
  }

  if (cleanModel) {
    args.push('-m', cleanModel);
  }
  if (cleanEffort) {
    args.push('-c', `model_reasoning_effort="${cleanEffort}"`);
  }

  const finalPrompt = String(prompt || '').trim() || buildDefaultPrompt(taskFile);
  args.push(finalPrompt);
  return { args, mcpDisabled: mcpToDisable, mcpKept: configuredMcp.filter(n => keepSet.has(n)) };
}

export function parseCliArgs(argv, env = process.env) {
  const opts = {
    taskFile: '.agy_codex_task.md',
    prompt: '',
    cwd: process.cwd(),
    model: (env?.AGY_CODEX_MODEL || '').trim(),
    effort: (env?.AGY_CODEX_EFFORT || 'low').trim(),
    sandbox: 'workspace-write',
    ephemeral: true,
    fullRuntime: env?.AGY_CODEX_FULL_RUNTIME === '1',
    keepMcp: [],
    codexBin: (env?.CODEX_BIN || 'codex').trim() || 'codex',
    codexHome: '',
    dryRun: false,
    help: false
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[++i];
    };
    if (arg === '-h' || arg === '--help') opts.help = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--keep-session') opts.ephemeral = false;
    else if (arg === '--full-runtime') opts.fullRuntime = true;
    else if (arg === '--task-file' || arg === '-f') opts.taskFile = next();
    else if (arg === '--prompt' || arg === '-p') opts.prompt = next();
    else if (arg === '--cwd' || arg === '-C') opts.cwd = next();
    else if (arg === '--model' || arg === '-m') opts.model = next();
    else if (arg === '--effort' || arg === '-e') opts.effort = next();
    else if (arg === '--sandbox' || arg === '-s') opts.sandbox = next();
    else if (arg === '--keep-mcp') opts.keepMcp.push(next());
    else if (arg === '--codex-bin') opts.codexBin = next();
    else if (arg === '--codex-home') opts.codexHome = next();
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

function printHelp() {
  console.log(`codex-lean-exec.mjs — Low-overhead non-interactive Codex CLI launcher

Usage:
  node codex-lean-exec.mjs [options]

Options:
  -f, --task-file <path>   Task Brief file relative to cwd (default: .agy_codex_task.md)
  -p, --prompt <text>      Custom prompt (overrides default task-file prompt)
  -C, --cwd <dir>          Workspace root directory (default: current directory)
  -m, --model <slug>       Codex model slug (default: $AGY_CODEX_MODEL or config.toml default)
  -e, --effort <level>     Reasoning effort (default: $AGY_CODEX_EFFORT or "low")
  -s, --sandbox <mode>     read-only | workspace-write | danger-full-access (default: workspace-write)
      --keep-mcp <name>    Keep a configured MCP server enabled (repeatable or comma-separated)
      --keep-session       Persist rollout session file (disables --ephemeral)
      --full-runtime       Do not disable memories/plugins/apps/browser_use/MCP servers
      --codex-bin <path>   Codex CLI binary path (default: $CODEX_BIN or "codex")
      --codex-home <dir>   Override $CODEX_HOME for config.toml inspection
      --dry-run            Print resolved command arguments without running Codex
  -h, --help               Show this help`);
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
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      printHelp();
      process.exit(0);
    }

    const resolvedCwd = resolve(opts.cwd);
    const taskPath = isAbsolute(opts.taskFile) ? opts.taskFile : join(resolvedCwd, opts.taskFile);
    if (!opts.dryRun && !opts.prompt && !existsSync(taskPath)) {
      console.error(`[codex-lean-exec] Task file not found: ${taskPath}`);
      process.exit(2);
    }

    const { args, mcpDisabled, mcpKept } = buildCodexExecArgs({
      taskFile: opts.taskFile,
      prompt: opts.prompt,
      cwd: resolvedCwd,
      model: opts.model,
      effort: opts.effort,
      sandbox: opts.sandbox,
      ephemeral: opts.ephemeral,
      fullRuntime: opts.fullRuntime,
      keepMcp: opts.keepMcp,
      codexHome: opts.codexHome
    });

    if (opts.dryRun) {
      console.log(JSON.stringify({
        bin: opts.codexBin,
        cwd: resolvedCwd,
        mcpDisabled,
        mcpKept,
        args
      }, null, 2));
      process.exit(0);
    }

    const res = spawnSync(opts.codexBin, args, {
      cwd: resolvedCwd,
      stdio: 'inherit',
      shell: false
    });
    if (res.error) {
      console.error(`[codex-lean-exec] Failed to spawn ${opts.codexBin}: ${res.error.message}`);
      process.exit(1);
    }
    process.exit(typeof res.status === 'number' ? res.status : 1);
  } catch (err) {
    console.error(`[codex-lean-exec] ${err.message}`);
    process.exit(1);
  }
}
