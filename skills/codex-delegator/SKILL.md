---
name: codex-delegator
description: 仅当涉及复杂核心业务逻辑、跨多文件深度重构、高难度算法/并发实现，或用户显式指定“交给 Codex 实现”时触发；常规编码、配置修改、类型定义、工具函数、样板代码、文档注释及小范围修复均由主控 Agent 直接完成，禁止委派 Codex。
---

# Codex 低消耗精准委派规范（High-AGY / Low-Codex SOP）

核心目标：**将 80% 以上的思考、检索、设计与常规编码留在主控 Agent（Antigravity）侧完成，最大化压低 Codex 的调用频次、上下文体积和 token 消耗。**

---

## 1. 严格分工与路由门禁（触发前必须逐项判定）

### 必须由主控 Agent 直接完成（严禁调用 Codex）
- **全部前置分析与后置闭环**：需求拆解、代码库全量检索与依赖梳理、架构与模块设计、精确文件与行号定位、接口/数据结构定义、边界条件与异常推导、代码审查（Diff Review）、完整测试回归与最终总结。
- **全部中低复杂度落盘改动**：
  - 配置文件修改（JSON / YAML / TOML / `.env` / 构建与脚本配置）
  - 类型定义与数据结构（TypeScript types / `.d.ts` / Python dataclass / TypedDict / Schema）
  - 简单工具函数、常规 CRUD、胶水代码、样板代码（boilerplate）
  - 文档、README、代码注释、文案调整
  - 简单 Bug 修复、局部单测补齐，或单文件 / 总改动量约 ≤ 150 行且逻辑清晰的改动
- **Codex 产出后的局部修补**：若审查发现缺 import、类型微调、小边界遗漏或 ≤ 30 行的偏差，**主控直接本地修改收尾**，禁止为此重开 Codex。

### 仅在满足以下条件之一时，才允许委派 Codex
1. **复杂核心业务逻辑**：多状态机流转、深层领域规则引擎、复杂事务/状态编排。
2. **跨多文件深度重构**：涉及 ≥ 4 个强耦合核心模块的大面积逻辑重写（纯机械重命名/移动不算，由主控直接改）。
3. **高难度算法 / 并发 / 底层实现**：复杂算法与数据结构、并发锁与竞态控制、二进制协议或高性能数值计算。
4. **用户显式指令**（如“交给 Codex 写 / 用 Codex 实现”）：仍须先由主控完成 100% 调研、文件定位与精确规约后，再按最小上下文移交。

---

## 2. 前置重计算与极简任务单（Task Brief）

委派前，主控必须已读完相关源码并定稿所有设计决策，随后在项目根目录生成或覆盖 `.agy_codex_task.md`。

### 上下文瘦身红线
- **严禁写入**：主控的思考过程、多轮聊天历史、需求背景故事、已否决的备选方案、整文件全文粘贴、或无关模块介绍。
- **体积硬预算**：总长度控制在 **≤ 150 行（约 1500 tokens 以内）**；必要代码片段仅保留修改点前后 **5–20 行锚点**。

### 固定 6 段极简模板
```markdown
## Goal
- <1-3 句精确可验收目标>

## Target Files & Exact Edits
- `<相对路径>:<行号或函数名>`: <确定性改动指令 1>
- `<相对路径>:<行号或函数名>`: <确定性改动指令 2>

## Contracts & Edge Cases
- 函数签名 / 输入输出类型：<已定稿契约>
- 边界与异常处理：<主控已推导完毕的边界条件>

## Anchor Snippets
- 仅贴最小必要上下文片段（带路径与行号），避免 Codex 全仓搜索

## Do Not Touch
- 严禁修改的文件/模块/外部接口边界

## Verify
- <仅 1 条最窄定向检查命令，例如单测文件或语法/类型检查；禁止全仓重型套件>
```

---

## 3. 合并批处理与轻量化 CLI 调用

### 合并批处理（严控调用次数）
- 同一需求中所有确需 Codex 落地的关联改动，**合并进单份 `.agy_codex_task.md` 一次性交付**，禁止把零碎改动拆成多次连续调用。
- 默认**禁用** `git worktree` 并行多开；仅当存在 ≥ 2 个体量极大且完全正交的核心模块，且单次上下文装不下时，才允许有限拆分。

### 启动前必须先询问用户选择 Codex 模型（Ask Before Launch）
- **未指定模型时先问用户**：在真正拉起 Codex CLI 执行前，如果用户在本轮指令中**没有明确指定**本次要使用的 Codex 模型，**必须先简短询问用户**本次希望使用哪个模型（可先参考本机 `~/.codex/config.toml` 或可用模型列表给出候选项，由用户选择具体模型 slug 或“沿用 `config.toml` 默认模型”，并可顺带确认推理档位 `low` / `medium`）。
- **已指定则直接执行**：若用户在本轮消息里已明确说出模型，无需重复追问，直接传入 `--model <用户指定模型>` 启动。
- **用户选择“默认”时**：省略 `--model`，沿用本机 `~/.codex/config.toml` 默认模型。

### 推荐：使用通用轻量化包装脚本（自动适配任意用户的 `config.toml`）
在项目根目录终端执行（自动启用 `--ephemeral`、`-s workspace-write`、关闭 `memories`/`plugins`/`apps`/`browser_use` 并动态禁用本机 `~/.codex/config.toml` 中已配置的 MCP，默认 `low` 推理档位；将 `<user-selected-model>` 替换为用户确认的模型，若用户选默认则省略 `--model`）：

```bash
node "$HOME/.gemini/skills/codex-delegator/scripts/codex-lean-exec.mjs" \
  --model <user-selected-model> \
  --effort low \
  --task-file .agy_codex_task.md
```

如需同时调整推理档位或保留某个文档 MCP（例如 `context7`）：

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

- **推理档位分级**：默认 `low`（主控已完成全部设计，Codex 仅做确定性代码落地）；仅高难度算法、复杂并发或深层多文件重构时上调为 `medium`；除非用户明确指定，**严禁**使用 `high` / `xhigh` / `max` / `ultra`。
- **模型选择**：**启动前默认必须先向用户确认模型**，拿到用户选择后显式传入 `--model <slug>`；仅当用户明确回复“按默认”或未指定具体 slug 时，才省略 `--model` 沿用本机 `~/.codex/config.toml` 或 `AGY_CODEX_MODEL` 配置。
- **禁止高频轮询**：执行 Codex 时直接等待进程退出或依赖系统异步完成通知，**严禁**写循环高频轮询终端/日志状态。

---

## 4. Diff 审查、重试硬上限与清理

1. 等待 Codex 退出后，主控运行 `git status` 和 `git diff` 逐行审查，并由主控执行完整验证/回归测试。
2. **重试硬上限 = 1 次**：
   - 若仅有局部小偏差（≤ 30 行、缺 import、小边界/类型/样式问题），**主控直接本地修复，禁止重调 Codex**。
   - 仅当核心复杂逻辑整体跑偏且修改面大时，才允许把 `.agy_codex_task.md` 替换为**极简增量修正单**（只列需修正项与报错关键行，禁止重贴历史），补派 **最多 1 次** Codex。
   - 若补派 1 次后仍未完全通过，立即停止委派 Codex，由主控直接接管收尾或向用户汇报阻塞点。
3. 审查与验证通过后，删除临时文件 `.agy_codex_task.md`，向用户简明汇报结果。
