#!/usr/bin/env node

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_TIMEOUT_SEC = 600;
const MAX_OUTPUT_CHARS = 32_000;
const MAX_STDERR_CHARS = 8_000;

function isExecutable(filePath) {
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function buildChildEnv(env = process.env) {
  const home = env.HOME || os.homedir();
  const existing = (env.PATH || "").split(path.delimiter).filter(Boolean);
  const extras = [
    path.dirname(process.execPath),
    path.join(home, ".minimax-code", "bin"),
    path.join(home, ".local", "bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ];
  const merged = [...existing];
  for (const dir of extras) {
    if (dir && !merged.includes(dir)) {
      merged.push(dir);
    }
  }
  return { ...env, PATH: merged.join(path.delimiter) };
}

export function resolveMcodeBinary(env = process.env) {
  if (env.MCODE_BIN && isExecutable(env.MCODE_BIN)) {
    return env.MCODE_BIN;
  }

  const home = env.HOME || os.homedir();
  const binName = process.platform === "win32" ? "mcode.cmd" : "mcode";
  const pathDirs = (env.PATH || "").split(path.delimiter).filter(Boolean);
  const candidates = [
    ...pathDirs.map((dir) => path.join(dir, binName)),
    path.join(home, ".minimax-code", "bin", binName),
    path.join(home, ".local", "bin", binName),
    "/opt/homebrew/bin/mcode",
    "/usr/local/bin/mcode",
  ];

  for (const candidate of candidates) {
    if (isExecutable(candidate)) {
      return candidate;
    }
  }

  return env.MCODE_BIN || "mcode";
}

export function truncateTail(str, maxChars) {
  if (!str || str.length <= maxChars) return str || "";
  return `...[truncated ${str.length - maxChars} chars]...\n${str.slice(-maxChars)}`;
}

export function parseMcodeJsonOutput(rawStdout) {
  const trimmed = (rawStdout || "").trim();
  if (!trimmed) {
    return {
      status: null,
      sessionId: null,
      runId: null,
      model: null,
      durationMs: null,
      usage: null,
      output: "",
    };
  }

  const lines = trimmed.split(/\r?\n/);
  let parsedResult = null;
  let lastSessionId = null;
  const textChunks = [];

  for (const line of lines) {
    const clean = line.trim();
    if (!clean.startsWith("{")) continue;
    try {
      const obj = JSON.parse(clean);
      const sid = obj.sessionId || obj.session_id || obj.session?.id;
      if (typeof sid === "string" && sid.trim()) {
        lastSessionId = sid.trim();
      }
      if (obj.type === "exec.result" || typeof obj.output === "string") {
        parsedResult = obj;
      } else if (typeof obj.delta === "string" && obj.type !== "reasoning") {
        textChunks.push(obj.delta);
      } else if (typeof obj.text === "string" && obj.type !== "reasoning") {
        textChunks.push(obj.text);
      }
    } catch {
      // Ignore non-JSON lines mixed into stdout.
    }
  }

  if (parsedResult) {
    const modelObj = parsedResult.model || parsedResult.requestedModel || null;
    const modelLabel =
      typeof modelObj === "string"
        ? modelObj
        : modelObj?.providerId && modelObj?.modelId
          ? `${modelObj.providerId}/${modelObj.modelId}`
          : modelObj?.modelId || null;

    return {
      status: parsedResult.status || null,
      sessionId: parsedResult.sessionId || parsedResult.session_id || lastSessionId,
      runId: parsedResult.runId || parsedResult.run_id || null,
      model: modelLabel,
      durationMs: typeof parsedResult.durationMs === "number" ? parsedResult.durationMs : null,
      usage: parsedResult.usage || null,
      output: truncateTail(
        typeof parsedResult.output === "string" ? parsedResult.output : textChunks.join("") || trimmed,
        MAX_OUTPUT_CHARS,
      ),
    };
  }

  return {
    status: null,
    sessionId: lastSessionId,
    runId: null,
    model: null,
    durationMs: null,
    usage: null,
    output: truncateTail(textChunks.join("") || trimmed, MAX_OUTPUT_CHARS),
  };
}

export function buildMcodeArgs(options) {
  const mode = options.command === "review" ? "review" : "exec";
  const args = ["exec"];

  if (mode === "review") {
    args.push("review");
  } else {
    args.push("--input", "-");
  }

  if (options.cwd) args.push("--cwd", path.resolve(options.cwd));
  if (options.model) args.push("--model", options.model);
  if (options.effort) args.push("--effort", options.effort);
  if (options.advisor) args.push("--advisor", options.advisor);
  if (options.permission) args.push("--permission", options.permission);
  if (options.contextMode) args.push("--mode", options.contextMode);
  if (options.promptMode) args.push("--prompt-mode", options.promptMode);
  if (options.session) args.push("--session", options.session);
  if (options.continueSession) args.push("--continue");
  if (options.profile) args.push("--profile", options.profile);
  if (options.timeout) args.push("--timeout", options.timeout);
  if (options.maxSteps) args.push("--max-steps", String(options.maxSteps));
  if (Array.isArray(options.files)) {
    for (const file of options.files) {
      args.push("--file", file);
    }
  }

  args.push("--output-format", "json");
  return args;
}

export function parseCliArgs(argv) {
  const opts = {
    command: "exec",
    cwd: null,
    model: null,
    effort: null,
    advisor: null,
    permission: null,
    contextMode: null,
    promptMode: null,
    session: null,
    continueSession: false,
    profile: null,
    timeout: null,
    timeoutSec: DEFAULT_TIMEOUT_SEC,
    maxSteps: null,
    files: [],
    task: null,
    taskFile: null,
  };

  let i = 0;
  if (argv[0] && !argv[0].startsWith("-")) {
    const cmd = argv[0].toLowerCase();
    if (["exec", "review", "doctor"].includes(cmd)) {
      opts.command = cmd;
      i = 1;
    }
  }

  const takeValue = (flag) => {
    if (i + 1 >= argv.length) {
      throw new Error(`Missing value for ${flag}`);
    }
    i += 1;
    return argv[i];
  };

  for (; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case "--cwd":
        opts.cwd = takeValue(arg);
        break;
      case "--model":
        opts.model = takeValue(arg);
        break;
      case "--effort":
        opts.effort = takeValue(arg);
        break;
      case "--advisor":
        opts.advisor = takeValue(arg);
        break;
      case "--permission":
        opts.permission = takeValue(arg);
        break;
      case "--mode":
        opts.contextMode = takeValue(arg);
        break;
      case "--prompt-mode":
        opts.promptMode = takeValue(arg);
        break;
      case "--session":
      case "--session-id":
        opts.session = takeValue(arg);
        break;
      case "--continue":
        opts.continueSession = true;
        break;
      case "--profile":
        opts.profile = takeValue(arg);
        break;
      case "--timeout":
        opts.timeout = takeValue(arg);
        break;
      case "--timeout-sec":
        opts.timeoutSec = Math.max(10, Number(takeValue(arg)));
        break;
      case "--max-steps":
        opts.maxSteps = Number(takeValue(arg));
        break;
      case "--file":
        opts.files.push(takeValue(arg));
        break;
      case "--task":
        opts.task = takeValue(arg);
        break;
      case "--task-file":
        opts.taskFile = takeValue(arg);
        break;
      case "-h":
      case "--help":
        opts.help = true;
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return opts;
}

async function readStdinText() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function runSubprocess(bin, args, { cwd, env, stdinText, timeoutSec, logFilePath }) {
  return new Promise((resolve) => {
    fs.mkdirSync(path.dirname(logFilePath), { recursive: true });
    const logStream = fs.createWriteStream(logFilePath, { flags: "a" });
    logStream.write(`=== mcode-run started at ${new Date().toISOString()} cwd=${cwd} ===\n`);
    logStream.write(`cmd: ${bin} ${args.join(" ")}\n\n`);

    const startedAt = Date.now();
    const child = spawn(bin, args, {
      cwd,
      env,
      stdio: [stdinText !== null ? "pipe" : "ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;

    const finish = (code, signal, spawnError = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const durationMs = Date.now() - startedAt;
      logStream.write(
        `\n=== mcode-run finished code=${code ?? "null"} signal=${signal ?? "null"} duration_ms=${durationMs} ===\n`,
      );
      logStream.end();
      resolve({
        exitCode: code,
        signal: signal || null,
        timedOut,
        spawnError,
        durationMs,
        stdout,
        stderr,
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill("SIGTERM");
      } catch {
        // Ignore.
      }
      setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // Ignore.
        }
      }, 3000).unref();
    }, timeoutSec * 1000);
    timer.unref();

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      logStream.write(chunk);
    });

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      logStream.write(`[stderr] ${chunk}`);
      if (stderr.length > MAX_STDERR_CHARS * 2) {
        stderr = stderr.slice(-MAX_STDERR_CHARS);
      }
    });

    child.on("error", (err) => finish(null, null, err.message));
    child.on("close", (code, signal) => finish(code, signal));

    if (stdinText !== null && child.stdin) {
      child.stdin.end(stdinText.endsWith("\n") ? stdinText : `${stdinText}\n`);
    }
  });
}

async function runDoctor(env = process.env) {
  const mcodeBin = resolveMcodeBinary(env);
  const childEnv = buildChildEnv(env);
  const res = await new Promise((resolve) => {
    const child = spawn(mcodeBin, ["--version"], {
      env: childEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // Ignore.
      }
      resolve({ ok: false, stdout, stderr: "Timed out checking mcode --version" });
    }, 10_000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ ok: false, stdout, stderr: err.message });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });

  const payload = {
    mcode_bin: mcodeBin,
    available: res.ok,
    version: res.ok ? res.stdout : null,
    error: res.ok ? null : res.stderr || "mcode not found",
  };
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
  process.exitCode = res.ok ? 0 : 1;
}

function formatSummary(result) {
  const lines = [
    `status: ${result.status}`,
    `exit_code: ${result.exitCode ?? "null"}`,
    `model: ${result.model || "default"}`,
    `session_id: ${result.sessionId || "none"}`,
    `duration_sec: ${(result.durationMs / 1000).toFixed(2)}`,
    `log_file: ${result.logFilePath}`,
  ];
  if (result.usage) {
    const u = result.usage;
    lines.push(
      `usage: input=${u.inputTokens ?? "?"} output=${u.outputTokens ?? "?"} cache_read=${u.cacheReadTokens ?? 0} total=${u.totalTokens ?? "?"}`,
    );
  }
  if (result.error) {
    lines.push(`error: ${result.error}`);
  }
  if (result.stderrTail) {
    lines.push("", "--- stderr ---", result.stderrTail);
  }
  lines.push("", "--- output ---", result.output || "(empty output)");
  return `${lines.join("\n")}\n`;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(
      [
        "Usage: node mcode-run.mjs [exec|review|doctor] [options]",
        "",
        "Options:",
        "  --cwd <path>             Workspace directory (default: current directory)",
        "  --model <provider/model> Model override (e.g. minimax/DeepSeek-Flash, minimax/MiniMax-M4)",
        "  --effort <level>         Reasoning effort (low|medium|high|xhigh|max|default)",
        "  --advisor <val>          Advisor override (e.g. off)",
        "  --permission <policy>    Permission policy (full|smart|off)",
        "  --mode <mode>            Context mode (standard|lightweight)",
        "  --prompt-mode <mode>     Prompt mode (tui|coding|work)",
        "  --session <id>           Resume an existing mcode session",
        "  --continue               Continue latest session in --cwd",
        "  --profile <name>         mcode profile name",
        "  --timeout <duration>     mcode --timeout flag (e.g. 300s)",
        "  --timeout-sec <n>        Process wall-clock backstop in seconds (default: 600)",
        "  --max-steps <n>          Maximum assistant steps",
        "  --file <path>            Attach file (repeatable)",
        "  --task <text>            Prompt text (or pass via --task-file / stdin)",
        "  --task-file <path>       Read prompt text from file",
      ].join("\n") + "\n",
    );
    return;
  }

  if (opts.command === "doctor") {
    await runDoctor(process.env);
    return;
  }

  const cwd = opts.cwd ? path.resolve(opts.cwd) : process.cwd();
  if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) {
    throw new Error(`Working directory does not exist: ${cwd}`);
  }

  let stdinText = null;
  if (opts.command !== "review") {
    if (opts.taskFile) {
      stdinText = fs.readFileSync(path.resolve(opts.taskFile), "utf8");
    } else if (typeof opts.task === "string") {
      stdinText = opts.task;
    } else {
      stdinText = await readStdinText();
    }
    if (!stdinText || !stdinText.trim()) {
      throw new Error("Task prompt is required via --task, --task-file, or stdin.");
    }
  }

  const mcodeBin = resolveMcodeBinary(process.env);
  const childEnv = buildChildEnv(process.env);
  const args = buildMcodeArgs({ ...opts, cwd });
  const logDir =
    process.env.MCODE_LOG_DIR || path.join(os.tmpdir(), "antigravity-mcode-subagent", "logs");
  const runTag = `mcode_${crypto.randomBytes(4).toString("hex")}`;
  const logFilePath = path.join(logDir, `${runTag}.log`);

  const raw = await runSubprocess(mcodeBin, args, {
    cwd,
    env: childEnv,
    stdinText,
    timeoutSec: opts.timeoutSec,
    logFilePath,
  });

  const parsed = parseMcodeJsonOutput(raw.stdout);
  const status = raw.timedOut
    ? "timed_out"
    : raw.spawnError
      ? "failed"
      : raw.exitCode === 0
        ? parsed.status || "succeeded"
        : "failed";

  const error = raw.timedOut
    ? `Timed out after ${opts.timeoutSec}s`
    : raw.spawnError
      ? `Failed to spawn "${mcodeBin}": ${raw.spawnError}`
      : null;

  process.stdout.write(
    formatSummary({
      status,
      exitCode: raw.exitCode,
      model: parsed.model || opts.model || null,
      sessionId: parsed.sessionId || opts.session || null,
      durationMs: parsed.durationMs ?? raw.durationMs,
      usage: parsed.usage,
      logFilePath,
      error,
      stderrTail: truncateTail(raw.stderr.trim(), MAX_STDERR_CHARS),
      output: parsed.output,
    }),
  );

  if (status !== "succeeded" && status !== "completed") {
    process.exitCode = raw.exitCode && raw.exitCode !== 0 ? raw.exitCode : 1;
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  main().catch((err) => {
    process.stderr.write(`Error: ${err.message}\n`);
    process.exitCode = 1;
  });
}
