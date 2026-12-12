# agy-codex-lean-delegator

[English](README_EN.md) | **简体中文**

面向 **Antigravity + 本地 Codex CLI** 协作工作流的低消耗合理分工委派方案（**Balanced Lean Delegation**）。

核心目标：**按 Antigravity 与 Codex 各自擅长合理分工，同时显著砍掉 Codex 的隐藏上下文膨胀、碎片化调用与无意义重试**——主控做好需求分析、代码库定位、架构/契约梳理、极小随手改动与 Diff 验收；实质性功能开发、多文件重构、核心逻辑、算法/并发与测试套件自然交由 Codex，通过极简任务单、启动前询问模型和轻量化启动器高效落地。

---

## 为什么默认委派配置会让 Codex 消耗飙升？

| 痛点 | 常见默认配置问题 | 本方案优化 |
| --- | --- | --- |
| **分工失衡 / 摸索浪费** | 要么把模糊探索、零星微调都丢给 Codex 扫全仓，要么反复在两端来回传话 | 按专长合理分工：主控负责检索定位、架构契约、≤ 30 行小修与 Diff 验收；中大型功能开发、重构、核心逻辑、算法与单测自然交给 Codex |
| **任务单过粗或冗余** | 要么规划太粗迫使 Codex 自行全仓 `rg`/读整文件；要么透传长思维链与历史对话 | 固定 6 段极简 Task Brief（预算 ≤ 150 行），仅传精确路径、行号锚点、定稿契约与 5–20 行片段 |
| **隐式上下文膨胀** | `codex exec` 默认加载 `memories`、`plugins`、`apps`、`browser_use` 及本机 `config.toml` 里的所有 MCP server，未读任务单前就注入海量工具 schema | 提供零依赖启动器 `codex-lean-exec.mjs`，动态探测本机 `config.toml` 并仅禁用实际存在的 MCP，同时关闭无关内置功能与会话落盘（`--ephemeral`） |
| **模型与档位不透明 / 旧参数报错** | 写死推理档位、静默选用昂贵模型，且旧参数 `--full-auto` 在新版 Codex CLI 已失效 | 启动前先询问用户选择 Codex 模型（本轮已指定则直接执行）；按复杂度在 `low`/`medium` 间选择档位，统一改用 `-s workspace-write` |
| **调用碎裂与无限重试** | 零碎改动多次拉起或盲目 `git worktree` 多开；审查有小瑕疵就反复重开 Codex | 同需求单次批处理；≤ 30 行小偏差主控顺手本地修尾；核心逻辑跑偏重试硬上限 = 1 次 |
| **轮询与重试偏密（Powertools）** | `agy-powertools` 外部子智能体默认 250ms 轮询、2 次自动重试、12–32 步上限 | 提供可选可回滚补丁：轮询放宽 6–8x、重试上限降为 1、步数上限收敛为 8/16、同步 `.agy-install.json` 校验值 |

---

## 目录结构

```text
.
├── skills/codex-delegator/SKILL.md            # Antigravity 主委派 Skill（合理分工 + 启动前问模型 + 极简任务单 + 批处理与重试上限）
├── codex/AGENTS.md                            # Codex 侧 Lean Worker Mode 全局执行纪律
├── bin/codex-lean-exec.mjs                    # 零依赖轻量化 Codex 启动器（动态探测本机 config.toml MCP，跨机器安全）
├── patches/agy-powertools/
│   ├── external-subagent.SKILL.md             # 改造后的 agy-powertools external-subagent Skill
│   ├── apply-powertools-patch.mjs             # 可逆、自动校验 SHA-256 的 agy-powertools 补丁脚本
│   └── README.md                              # Powertools 补丁详情与 MIT 上游声明
├── scripts/
│   ├── install.mjs                            # 一键安装（自动保留原始备份）
│   ├── uninstall.mjs                          # 一键回滚/卸载（精确恢复安装前状态）
│   └── smoke-test.mjs                         # 离线自测 + 隐私/密钥扫描（0 API 消耗）
├── README.md
├── README_EN.md
└── LICENSE
```

---

## 快速安装

环境要求：Node.js `>= 20`（建议 `>= 22.13`）、已安装 Antigravity 与本地 `codex` CLI。

### 1. 基础安装（`codex-delegator` Skill + 轻量启动器 + `~/.codex/AGENTS.md`）

```bash
node scripts/install.mjs
```

### 2. 同时加固本机已安装的 `agy-powertools`（可选）

如果你已安装 [`agy-powertools`](https://github.com/WhiteBr1ck/agy-powertools) 并计划使用其「外部子智能体（Codex）」，可加上 `--with-powertools`：

```bash
node scripts/install.mjs --with-powertools
```

常用安装选项：
- `--dry-run`：仅预览将要修改的路径，不写入磁盘
- `--skip-agents-md`：不覆盖已有的 `~/.codex/AGENTS.md`
- `--with-powertools`：同时应用 `agy-powertools` 补丁并同步 `.agy-install.json` SHA-256

> **生效提示**：安装完成后，**新开 Antigravity 会话或重启 Antigravity** 以加载更新后的 Skill 触发描述；`~/.codex/AGENTS.md` 在下一次 `codex exec` 时立即生效。

---

## 轻量启动器 `codex-lean-exec.mjs` 用法

`install.mjs` 会自动将其安装至 `~/.gemini/skills/codex-delegator/scripts/codex-lean-exec.mjs`。与把 `-c mcp_servers.xxx.enabled=false` 写死在文档里不同，它会**动态读取当前用户 `$CODEX_HOME/config.toml` 中实际存在的 `[mcp_servers.<name>]`** 再禁用，避免不同机器因 MCP 名称不同触发 Codex `invalid transport` 报错。

```bash
# 默认：--ephemeral + -s workspace-write + effort=low + 关闭 memories/plugins/apps/browser_use 及本机已配 MCP
node "$HOME/.gemini/skills/codex-delegator/scripts/codex-lean-exec.mjs" \
  --task-file .agy_codex_task.md

# 核心复杂逻辑/深层重构：显式升档 medium 并指定模型
node "$HOME/.gemini/skills/codex-delegator/scripts/codex-lean-exec.mjs" \
  --model gpt-6.2-sol \
  --effort medium \
  --task-file .agy_codex_task.md

# 仅本任务保留某个文档 MCP（如 context7）
node "$HOME/.gemini/skills/codex-delegator/scripts/codex-lean-exec.mjs" \
  --keep-mcp context7 \
  --task-file .agy_codex_task.md

# 预览最终生成的参数（不调用 Codex、0 消耗）
node "$HOME/.gemini/skills/codex-delegator/scripts/codex-lean-exec.mjs" --dry-run
```

支持的环境变量：
- `AGY_CODEX_MODEL`：可选默认 Codex 模型 slug（未设置时沿用 `~/.codex/config.toml`）
- `AGY_CODEX_EFFORT`：默认推理档位（默认 `low`）
- `AGY_CODEX_FULL_RUNTIME=1`：临时恢复 Codex 完整插件/记忆/MCP 运行环境

---

## 回滚与卸载

安装器首次运行时会自动将你原有的 `SKILL.md`、`~/.codex/AGENTS.md` 以及 `agy-powertools` 原始文件备份到本地。随时可一键恢复安装前状态：

```bash
# 一键恢复原始配置并回滚 agy-powertools 补丁
node scripts/uninstall.mjs

# 如只需单独回滚 agy-powertools 补丁
node patches/agy-powertools/apply-powertools-patch.mjs --rollback
```

恢复后重启 Antigravity 即可切回默认配置。

---

## 本地自测（0 API 消耗）

```bash
node scripts/smoke-test.mjs
```

自测会验证：
1. `codex-lean-exec.mjs` 动态解析 `config.toml`、空配置容错、`--keep-mcp` 与 `--full-runtime`
2. `install.mjs` / `uninstall.mjs` 沙箱安装、二次安装不覆写原始备份、以及字节级精确恢复
3. `agy-powertools` 补丁的 CRLF 保持、幂等重入、SHA-256 校验与完整回滚
4. 全仓隐私与敏感信息扫描（确保不含本机用户路径、密钥、邮箱等）

---

## 许可与致谢

- 本仓库采用 **MIT License**（详见 [LICENSE](LICENSE)）。
- `patches/agy-powertools/` 下的可选补丁脚本面向开源项目 [WhiteBr1ck/agy-powertools](https://github.com/WhiteBr1ck/agy-powertools)（MIT License），本仓库未包含或再分发其上游源码。
