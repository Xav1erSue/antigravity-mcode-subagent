# Antigravity MiniMax Code (`mcode`) Subagent

零依赖的 Google Antigravity 插件：通过极薄的原生子代理封装（`mcode-worker`），将独立编码、代码审阅与代码库调研任务委派给本机 **MiniMax Code（`mcode`）** 执行。

让 Antigravity 主会话专注架构、方案与验收，把高频文件读写与迭代执行交给 `mcode exec`，同时原生享有 Antigravity 的事件唤醒（零轮询）与 `Workspace: "share"` 并行隔离能力。

[English README](./README.md)

## 特性

- **原生子代理薄封装**：通过 Antigravity 原生 `invoke_subagent` 调起 `mcode-worker`，彻底消除 MCP 轮询与主会话上下文重复重传，并直接复用原生并行工作区隔离。
- **零外部依赖**：纯 Node.js（`>= 20`），无需 `npm install`。
- **安全传递长 Prompt**：通过 stdin（`mcode exec --input -`）传递任务正文，彻底规避多行文本、引号与特殊字符转义问题。
- **会话续跑与缓存复用**：自动提取并返回 `session_id`，返工修复或多轮复审时可原会话续跑，最大化命中 Prompt Cache。
- **按任务灵活控制**：支持单次覆盖 `model`（如 `minimax/DeepSeek-Flash`、`minimax/MiniMax-M4`）、`effort`、`permission`（`full` / `smart` / `off`）及 `command`（`exec` / `review` / `doctor`）。

## 环境要求

- Google Antigravity（Desktop 或 CLI）
- Node.js 20+
- 本机已安装并登录 [MiniMax Code（`mcode`）](https://github.com/MiniMax-AI/minimax-code)

## 安装

```bash
agy plugin validate --strict ./antigravity-mcode-subagent
agy plugin install ./antigravity-mcode-subagent
```

或直接将本目录复制到 `~/.gemini/config/plugins/mcode-subagent`。

## 架构说明

```text
Antigravity 主会话
  └─ invoke_subagent(TypeName="mcode-worker", Model="flash_lite", Workspace="share"|"inherit")
       └─ node scripts/mcode-run.mjs exec|review|doctor ...
            └─ mcode exec --input - --output-format json ...
```

- `agents/mcode-worker.md`：极薄转发壳——严禁自行读代码、分析或修改文件，只调用一次 `mcode-run.mjs` 并原样返回结果。
- `scripts/mcode-run.mjs`：自动探测 `mcode` 路径（包含 `~/.minimax-code/bin/mcode`），stdin 安全传入任务，完整日志落盘，只输出干净的 `session_id`、用量与正文。
- `skills/mcode-subagent/SKILL.md`：向主会话说明参数契约与最佳实践。

## 测试

```bash
node --test tests/test_runner.mjs
```

## License

[MIT](./LICENSE)
