---
name: codex-delegator
description: Antigravity 与本地 Codex CLI 的合理分工与低消耗委派规范。涉及实质性功能开发、多文件代码改动/重构、核心业务逻辑、算法/并发实现、配套单测编写，或用户显式指定“交给 Codex 实现”时触发；需求澄清、全局检索与架构设计、极小随手改动及最终 Diff 验收留在主控 Agent 完成。
---

# Codex 低消耗合理分工委派规范（Balanced Lean Delegation SOP）

核心理念：**按 Antigravity 与 Codex 各自擅长合理分工——不刻意强迫主控包揽全部编码，也不把模糊摸索或冗余上下文扔给 Codex。** 主控负责需求分析、代码库定位、架构/契约梳理与最终验收，Codex 通过极简任务单与轻量化运行参数高效落地代码实现。

---

## 1. 合理分工与路由原则（按专长分配）

### 更适合留在主控 Agent（Antigravity）直接完成
- **前置协同与后置闭环**：需求拆解、大上下文代码库/文档检索、架构与模块边界设计、精确文件与接口契约整理、代码审查（`git diff` Review）、完整验收测试与最终总结。
- **极小/即时随手改动**：单行 typo、简单文案/注释微调、零星配置改动、清晰的小修复（约 ≤ 30 行），拉起外部 CLI 反而增加等待延迟的场景。
- **Codex 产出后的小幅收尾**：若审查仅发现缺 import、微小类型/边界调整或 ≤ 30 行局部偏差，**主控顺手本地修完**，不必为此重开 Codex。

### 适合自然委派给 Codex CLI
1. **实质性功能开发与多文件改动**：目标文件与接口契约清晰后的模块开发、多文件联动修改或功能补全。
2. **核心业务逻辑与重构**：状态机流转、领域规则引擎、跨模块逻辑重构与结构整理。
3. **算法 / 并发 / 底层实现与测试套件**：算法与数据结构、并发与异步控制、底层协议或配套单元/集成测试编写。
4. **用户显式指令**（如“交给 Codex 写 / 用 Codex 实现”）：主控先完成必要的定位与清晰规约，再按精简任务单移交。

---

## 2. 极简任务单（Task Brief）

委派前，主控整理好目标文件与设计契约，在项目根目录生成或覆盖 `.agy_codex_task.md`，让 Codex 零摸索直接落盘写代码。

### 上下文瘦身原则
- **避免冗余**：不粘贴主控的冗长思考过程、多轮聊天历史、已否决方案、整文件全文或无关模块说明。
- **体积预算**：总长度控制在 **≤ 150 行（约 1500 tokens 以内）**；必要代码片段仅保留修改点前后 **5–20 行锚点**。

### 固定 6 段极简模板
```markdown
## Goal
- <1-3 句精确可验收目标>

## Target Files & Exact Edits
- `<相对路径>:<行号或函数名>`: <清晰改动指令 1>
- `<相对路径>:<行号或函数名>`: <清晰改动指令 2>

## Contracts & Edge Cases
- 函数签名 / 输入输出类型：<已定稿契约>
- 边界与异常处理：<关键边界条件>

## Anchor Snippets
- 仅贴最小必要上下文片段（带路径与行号），避免 Codex 全仓搜索

## Do Not Touch
- 严禁修改的文件/模块/外部接口边界

## Verify
- <仅 1 条最窄定向检查命令，例如单测文件或语法/类型检查；禁止全仓重型套件>
```

---

## 3. 合并批处理与轻量化 CLI 调用

### 合并批处理（避免碎片化调用）
- 同一需求中关联的 Codex 改动，**合并进单份 `.agy_codex_task.md` 一次性交付**，避免把零碎小改动拆成多次连续调用。
- 默认不盲目多开 `git worktree`；仅当存在 ≥ 2 个体量大且完全正交的独立模块时再拆分。

### 启动前必须先询问用户选择 Codex 模型（Ask Before Launch）
- **未指定模型时先问用户**：在真正拉起 Codex CLI 执行前，如果用户在本轮指令中**没有明确指定**本次要使用的 Codex 模型，**必须先简短询问用户**本次希望使用哪个模型（可先参考本机 `~/.codex/config.toml` 或可用模型列表给出候选项，由用户选择具体模型 slug 或“沿用 `config.toml` 默认模型”，并可顺带确认推理档位 `low` / `medium`）。
- **已指定则直接执行**：若用户在本轮消息里已明确说出模型，无需重复追问，直接传入 `--model <用户指定模型>` 启动。
- **用户选择“默认”时**：省略 `--model`，沿用本机 `~/.codex/config.toml` 默认模型。

### 推荐：使用通用轻量化包装脚本（自动适配任意用户的 `config.toml`）
在项目根目录终端执行（自动启用 `--ephemeral`、`-s workspace-write`、关闭 `memories`/`plugins`/`apps`/`browser_use` 并动态禁用本机 `~/.codex/config.toml` 中已配置的 MCP；将 `<user-selected-model>` 替换为用户确认的模型，若用户选默认则省略 `--model`）：

```bash
node "$HOME/.gemini/skills/codex-delegator/scripts/codex-lean-exec.mjs" \
  --model <user-selected-model> \
  --effort low \
  --task-file .agy_codex_task.md
```

如需升档推理或保留某个文档 MCP（例如 `context7`）：

```bash
node "$HOME/.gemini/skills/codex-delegator/scripts/codex-lean-exec.mjs" \
  --model <user-selected-model> \
  --effort medium \
  --keep-mcp context7 \
  --task-file .agy_codex_task.md
```

如未安装包装脚本，也可直接运行等价的原生命令（仅需关闭 `memories` / `plugins` / `apps` / `browser_use`，避免硬编码不存在的 `mcp_servers.<name>`）：

```bash
codex exec --ephemeral -s workspace-write \
  --disable memories --disable plugins --disable apps --disable browser_use \
  -c 'memories.use_memories=false' -c 'memories.generate_memories=false' \
  -m <user-selected-model> \
  -c model_reasoning_effort="low" \
  "只阅读当前目录的 .agy_codex_task.md 并严格按其中的精确文件路径与改动点直接修改代码，禁止全仓扫描或读取无关文件；完成后仅运行 Verify 中的单条命令（若失败最多精准自修 1 次，仍失败立刻停止并输出错误摘要）；最终仅用 5 行以内列出改动文件与检查结果。"
```

- **推理档位按需选择**：规格清晰的功能与常规重构默认 `low`；核心复杂逻辑、深层多文件重构或算法/并发任务使用 `medium`；`high` / `xhigh` / `max` 仅在用户明确要求时使用。
- **模型选择**：**启动前默认必须先向用户确认模型**，拿到用户选择后显式传入 `--model <slug>`；仅当用户明确回复“按默认”时，省略 `--model` 沿用本机 `~/.codex/config.toml` 或 `AGY_CODEX_MODEL` 配置。
- **禁止高频轮询**：执行 Codex 时直接等待进程退出或依赖系统异步完成通知，**严禁**写循环高频轮询终端/日志状态。

---

## 4. Diff 审查、重试硬上限与清理

1. 等待 Codex 退出后，主控运行 `git status` 和 `git diff` 审查改动，并执行必要验证/测试。
2. **重试硬上限 = 1 次**：
   - 若仅有局部小偏差（≤ 30 行、缺 import、小边界/类型/样式问题），**主控顺手本地修复**，无需重调 Codex。
   - 若核心逻辑偏差较大，将 `.agy_codex_task.md` 替换为**极简增量修正单**（只列需修正项与报错关键行，不重贴历史），补派 **最多 1 次** Codex。
   - 若补派 1 次后仍未通过，停止重复委派，由主控直接接管收尾或向用户汇报阻塞点。
3. 审查与验证通过后，删除临时文件 `.agy_codex_task.md`，向用户简明汇报结果。
