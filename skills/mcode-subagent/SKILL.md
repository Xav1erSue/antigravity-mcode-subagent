---
name: mcode-subagent
description: Delegate independent coding, review, or codebase research tasks to MiniMax Code (mcode) via the bundled native mcode-worker subagent.
---

# MiniMax Code (`mcode`) Subagent Delegation

Offload well-scoped implementation, frontend/UX building, review, or codebase exploration tasks to local **MiniMax Code (`mcode`)** through the native `mcode-worker` subagent.

## How to Invoke

Use Antigravity's native `invoke_subagent` tool with:
- `TypeName`: `mcode-worker`
- `Model`: `flash_lite` (lightweight forwarding shell; `mcode-worker` does zero reasoning and only forwards to `mcode`)
- `Workspace`:
  - `inherit` for read-only tasks or non-overlapping writes
  - `share` for parallel write tasks that need isolated working copies
- `Prompt`: Include runtime controls at the top followed by the self-contained task contract.

### Prompt Template

```text
command: exec
cwd: /abs/path/to/repo
model: minimax/DeepSeek-Flash
effort: high
permission: full
session_id: <optional, pass to resume an earlier run>

Task:
<Concise, self-contained instructions with file paths, writable boundaries, and verification commands.>
```

### Runtime Controls

| Field | Values / Notes |
| --- | --- |
| `command` | `exec` (default), `review` (reviews git changes), or `doctor` (checks `mcode` binary/version) |
| `model` | `provider/model` ID from `~/.minimax/config.yaml` (e.g. `minimax/DeepSeek-Flash`, `minimax/MiniMax-M4`) |
| `effort` | `low`, `medium`, `high`, `xhigh`, `max`, `default` |
| `permission` | `full` (write/shell allowed), `smart`, or `off` (strict read-only without tool writes) |
| `session_id` | Returned by a prior run; pass it on follow-up fixes or multi-round re-reviews to reuse prompt cache |
| `prompt_mode` | Optional: `coding`, `work`, or `tui` |
| `mode` | Optional: `standard` or `lightweight` |

## Best Practices

1. **Pass file paths, not file dumps**: `mcode` reads files directly from `cwd`.
2. **Always verify in the parent session**: Inspect `git diff` and test results directly; never trust a subagent summary blindly.
3. **Resume sessions on rework or re-review**: Pass the returned `session_id` to preserve context and maximize prompt cache hits.
4. **No polling**: `invoke_subagent` uses reactive wakeup; dispatch parallel `mcode-worker` calls in one turn and wait for completion notifications.
