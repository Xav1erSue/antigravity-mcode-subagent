# Antigravity MiniMax Code (`mcode`) Subagent

Zero-dependency Google Antigravity plugin that delegates independent coding, review, and codebase exploration tasks to **MiniMax Code (`mcode`)** through a thin native Antigravity subagent (`mcode-worker`).

Keep your primary Antigravity session focused on architecture, planning, and verification while offloading high-volume file edits and iterative execution to `mcode exec` with reactive wakeup and native workspace isolation.

[中文文档](./README.zh-CN.md)

## Features

- **Native Subagent Wrapper**: Uses Antigravity's native `invoke_subagent` (`mcode-worker`) instead of MCP polling—zero context re-transmission loops and native `Workspace: "share"` parallel isolation.
- **Zero External Dependencies**: Pure Node.js (`>= 20`), no `npm install`.
- **Safe Prompt Forwarding**: Sends multiline prompts over stdin (`mcode exec --input -`) so quotes, code blocks, and shell variables never break escaping.
- **Session Resumption**: Extracts and returns `session_id` so follow-up fixes or multi-round reviews reuse the existing `mcode` session and prompt cache.
- **Per-Task Controls**: Override `model` (e.g. `minimax/DeepSeek-Flash`, `minimax/MiniMax-M4`), `effort`, `permission` (`full`, `smart`, `off`), and `command` (`exec`, `review`, `doctor`) per call.

## Prerequisites

- Google Antigravity (Desktop or CLI)
- Node.js 20+
- Local [MiniMax Code (`mcode`)](https://github.com/MiniMax-AI/minimax-code) installed and signed in

## Install

```bash
agy plugin validate --strict ./antigravity-mcode-subagent
agy plugin install ./antigravity-mcode-subagent
```

Or copy the directory directly into `~/.gemini/config/plugins/mcode-subagent`.

## Architecture

```text
Antigravity Parent Session
  └─ invoke_subagent(TypeName="mcode-worker", Model="flash_lite", Workspace="share"|"inherit")
       └─ node scripts/mcode-run.mjs exec|review|doctor ...
            └─ mcode exec --input - --output-format json ...
```

- `agents/mcode-worker.md`: Minimal forwarding subagent—never inspects the repo or edits files itself; runs `mcode-run.mjs` once and returns its output verbatim.
- `scripts/mcode-run.mjs`: Auto-discovers `mcode` (including `~/.minimax-code/bin/mcode`), pipes prompt via stdin, logs full output to disk, and prints a clean summary with `session_id`, `usage`, and `output`.
- `skills/mcode-subagent/SKILL.md`: Documents the delegation contract for the parent agent.

## Testing

```bash
node --test tests/test_runner.mjs
```

## License

[MIT](./LICENSE)
