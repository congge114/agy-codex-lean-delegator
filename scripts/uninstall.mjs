#!/usr/bin/env node
/**
 * uninstall.mjs — Restore original pre-install configs & rollback agy-powertools patch.
 */

import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rollbackPowertoolsPatch } from '../patches/agy-powertools/apply-powertools-patch.mjs';

export function uninstallAll({ home = homedir(), keepPowertools = false } = {}) {
  const root = resolve(home);
  const skillDir = join(root, '.gemini', 'skills', 'codex-delegator');
  const skillTarget = join(skillDir, 'SKILL.md');
  const launcherTarget = join(skillDir, 'scripts', 'codex-lean-exec.mjs');
  const configSkillLink = join(root, '.gemini', 'config', 'skills', 'codex-delegator');
  const codexAgentsTarget = join(root, '.codex', 'AGENTS.md');
  const backupRoot = join(root, '.gemini', 'backups', 'agy-codex-lean-delegator');
  const originalManifestPath = join(backupRoot, 'original-manifest.json');
  const origDir = join(backupRoot, 'original');

  const actions = [];

  if (existsSync(originalManifestPath)) {
    const manifest = JSON.parse(readFileSync(originalManifestPath, 'utf8'));

    if (manifest.hadSkill && existsSync(join(origDir, 'SKILL.md'))) {
      mkdirSync(dirname(skillTarget), { recursive: true });
      copyFileSync(join(origDir, 'SKILL.md'), skillTarget);
      actions.push('restored SKILL.md');
    } else if (existsSync(skillTarget)) {
      unlinkSync(skillTarget);
      actions.push('removed SKILL.md');
    }

    if (manifest.hadLauncher && existsSync(join(origDir, 'codex-lean-exec.mjs'))) {
      mkdirSync(dirname(launcherTarget), { recursive: true });
      copyFileSync(join(origDir, 'codex-lean-exec.mjs'), launcherTarget);
      actions.push('restored codex-lean-exec.mjs');
    } else if (existsSync(launcherTarget)) {
      unlinkSync(launcherTarget);
      actions.push('removed codex-lean-exec.mjs');
      try { rmSync(join(skillDir, 'scripts'), { recursive: true, force: true }); } catch {}
    }

    if (!manifest.hadConfigSkillEntry) {
      try {
        const st = lstatSync(configSkillLink);
        if (st.isSymbolicLink()) unlinkSync(configSkillLink);
        else rmSync(configSkillLink, { recursive: true, force: true });
        actions.push('removed config/skills/codex-delegator');
      } catch {}
    }

    if (!manifest.skipAgentsMd) {
      if (manifest.hadCodexAgents && existsSync(join(origDir, 'AGENTS.md'))) {
        mkdirSync(dirname(codexAgentsTarget), { recursive: true });
        copyFileSync(join(origDir, 'AGENTS.md'), codexAgentsTarget);
        actions.push('restored ~/.codex/AGENTS.md');
      } else if (existsSync(codexAgentsTarget)) {
        unlinkSync(codexAgentsTarget);
        actions.push('removed ~/.codex/AGENTS.md');
      }
    }

    rmSync(backupRoot, { recursive: true, force: true });
  } else {
    actions.push('no install backup manifest found (skipped core config restore)');
  }

  let powertoolsResult = null;
  if (!keepPowertools) {
    powertoolsResult = rollbackPowertoolsPatch({ home: root });
  }

  return { ok: true, actions, powertools: powertoolsResult };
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
  let keepPowertools = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--keep-powertools') keepPowertools = true;
    else if (a === '--home') home = resolve(args[++i]);
    else if (a === '-h' || a === '--help') {
      console.log('Usage: node scripts/uninstall.mjs [--keep-powertools] [--home <dir>]');
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(1);
    }
  }

  try {
    const res = uninstallAll({ home, keepPowertools });
    console.log(JSON.stringify(res, null, 2));
  } catch (err) {
    console.error(`[uninstall] ${err.message}`);
    process.exit(1);
  }
}
