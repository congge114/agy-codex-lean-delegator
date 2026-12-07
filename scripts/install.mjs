#!/usr/bin/env node
/**
 * install.mjs — Install Antigravity High-AGY / Low-Codex delegation config & scripts.
 *
 * Actions:
 *   1. Backs up pre-existing `~/.gemini/skills/codex-delegator/SKILL.md` and `~/.codex/AGENTS.md`
 *   2. Installs `skills/codex-delegator/SKILL.md` and `scripts/codex-lean-exec.mjs`
 *   3. Ensures `~/.gemini/config/skills/codex-delegator` links to `~/.gemini/skills/codex-delegator`
 *   4. Installs `~/.codex/AGENTS.md` (unless `--skip-agents-md`)
 *   5. Optionally patches local `agy-powertools` when `--with-powertools` is passed
 */

import { chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPowertoolsPatch } from '../patches/agy-powertools/apply-powertools-patch.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');

export function installAll({
  home = homedir(),
  withPowertools = false,
  skipAgentsMd = false,
  dryRun = false
} = {}) {
  const root = resolve(home);
  const skillDir = join(root, '.gemini', 'skills', 'codex-delegator');
  const skillTarget = join(skillDir, 'SKILL.md');
  const launcherTarget = join(skillDir, 'scripts', 'codex-lean-exec.mjs');
  const configSkillsDir = join(root, '.gemini', 'config', 'skills');
  const configSkillLink = join(configSkillsDir, 'codex-delegator');
  const codexAgentsTarget = join(root, '.codex', 'AGENTS.md');
  const backupRoot = join(root, '.gemini', 'backups', 'agy-codex-lean-delegator');
  const originalManifestPath = join(backupRoot, 'original-manifest.json');

  const skillSrc = join(REPO_ROOT, 'skills', 'codex-delegator', 'SKILL.md');
  const launcherSrc = join(REPO_ROOT, 'bin', 'codex-lean-exec.mjs');
  const agentsSrc = join(REPO_ROOT, 'codex', 'AGENTS.md');

  const plan = {
    home: root,
    skillTarget,
    launcherTarget,
    configSkillLink,
    codexAgentsTarget: skipAgentsMd ? null : codexAgentsTarget,
    withPowertools,
    dryRun
  };

  if (dryRun) {
    const pt = withPowertools ? applyPowertoolsPatch({ home: root, dryRun: true }) : null;
    return { ok: true, dryRun: true, plan, powertools: pt };
  }

  // Preserve original pre-install files once so uninstall always restores true originals
  if (!existsSync(originalManifestPath)) {
    const origDir = join(backupRoot, 'original');
    mkdirSync(origDir, { recursive: true });
    const manifest = {
      createdAt: new Date().toISOString(),
      hadSkill: existsSync(skillTarget),
      hadLauncher: existsSync(launcherTarget),
      hadConfigSkillEntry: Boolean(safeLstat(configSkillLink)),
      hadCodexAgents: existsSync(codexAgentsTarget),
      skipAgentsMd
    };
    if (manifest.hadSkill) copyFileSync(skillTarget, join(origDir, 'SKILL.md'));
    if (manifest.hadLauncher) copyFileSync(launcherTarget, join(origDir, 'codex-lean-exec.mjs'));
    if (manifest.hadCodexAgents) copyFileSync(codexAgentsTarget, join(origDir, 'AGENTS.md'));
    writeFileSync(originalManifestPath, JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 });
  }

  // 1. Install skill + lean launcher
  mkdirSync(dirname(launcherTarget), { recursive: true });
  copyFileSync(skillSrc, skillTarget);
  copyFileSync(launcherSrc, launcherTarget);
  try { chmodSync(launcherTarget, 0o755); } catch {}

  // 2. Link ~/.gemini/config/skills/codex-delegator -> ~/.gemini/skills/codex-delegator
  mkdirSync(configSkillsDir, { recursive: true });
  let linkMode = 'existing';
  if (!safeLstat(configSkillLink)) {
    try {
      symlinkSync(skillDir, configSkillLink, process.platform === 'win32' ? 'junction' : 'dir');
      linkMode = 'symlink';
    } catch {
      cpSync(skillDir, configSkillLink, { recursive: true });
      linkMode = 'copy-fallback';
    }
  } else if (!safeLstat(configSkillLink).isSymbolicLink()) {
    // If user had a physical directory under config/skills/codex-delegator, sync SKILL.md & launcher there too
    mkdirSync(join(configSkillLink, 'scripts'), { recursive: true });
    copyFileSync(skillSrc, join(configSkillLink, 'SKILL.md'));
    copyFileSync(launcherSrc, join(configSkillLink, 'scripts', 'codex-lean-exec.mjs'));
    linkMode = 'synced-dir';
  }

  // 3. Install ~/.codex/AGENTS.md
  if (!skipAgentsMd) {
    mkdirSync(dirname(codexAgentsTarget), { recursive: true });
    copyFileSync(agentsSrc, codexAgentsTarget);
  }

  // 4. Optional agy-powertools patch
  let powertoolsResult = null;
  if (withPowertools) {
    powertoolsResult = applyPowertoolsPatch({ home: root, dryRun: false });
  }

  return {
    ok: true,
    plan,
    linkMode,
    backupManifest: originalManifestPath,
    powertools: powertoolsResult
  };
}

function safeLstat(p) {
  try { return lstatSync(p); } catch { return null; }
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
  let home = homedir();
  let withPowertools = false;
  let skipAgentsMd = false;
  let dryRun = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--with-powertools') withPowertools = true;
    else if (a === '--skip-agents-md') skipAgentsMd = true;
    else if (a === '--dry-run') dryRun = true;
    else if (a === '--home') home = resolve(args[++i]);
    else if (a === '-h' || a === '--help') {
      console.log(`Usage: node scripts/install.mjs [options]

Options:
  --with-powertools  Also patch local agy-powertools external-subagent & codex-bridge
  --skip-agents-md   Do not overwrite ~/.codex/AGENTS.md
  --dry-run          Preview installation plan without writing files
  --home <dir>       Override home directory (useful for sandbox testing)`);
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(1);
    }
  }

  try {
    const res = installAll({ home, withPowertools, skipAgentsMd, dryRun });
    console.log(JSON.stringify(res, null, 2));
    if (!dryRun) {
      console.log('\nDone! Start a new Antigravity conversation (or restart Antigravity) to reload the updated skill trigger description.');
    }
  } catch (err) {
    console.error(`[install] ${err.message}`);
    process.exit(1);
  }
}
