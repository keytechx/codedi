# CLAUDE.md - Project Knowledge for richcode

## Project Overview

**richcode** is a lightweight, terminal-based AI coding agent powered by local LLMs via LM Studio. It provides an interactive CLI where an AI assistant can read files, write code, execute shell commands, and search through codebases. Think of it as a local alternative to cloud-based coding assistants.

## Tech Stack

- **Language:** TypeScript (strict mode)
- **Runtime:** Node.js 18+
- **Module System:** ES Modules (`"type": "module"` in package.json)
- **Build:** `tsc` targeting ES2022 with NodeNext module resolution
- **Key Dependencies:** commander (CLI), chalk (colors), ora (spinners), diff (unified diffs), glob (file patterns)

## Commands

```bash
npm run build     # Compile TypeScript to dist/
npm run dev       # Run directly with tsx (development)
npm start         # Run compiled version from dist/
```

## CLI Usage

```bash
richcode [options]
  -m, --model <model>    Specify the LM Studio model
  -u, --url <url>        LM Studio API endpoint (default: http://127.0.0.1:1234/v1)
  -c, --continue         Continue the last session
  -r, --readonly         Read-only mode (no write/bash tools)
  -p, --print <prompt>   One-shot mode: print response and exit
```

## Project Structure

```
src/
├── cli.ts                    # Entry point - CLI argument parsing with Commander
├── config.ts                 # Configuration loading/saving (~/.richcode/config.json)
├── agent/
│   ├── agent-session.ts      # Core agent loop: streaming, tool execution, message history
│   ├── context.ts            # Token estimation (~4 chars/token) and context window compaction
│   └── system-prompt.ts      # System prompt builder with tool descriptions
├── llm/
│   ├── lmstudio.ts           # LM Studio API client (OpenAI-compatible, SSE streaming)
│   └── model-registry.ts     # Known model configs (context windows, capabilities)
├── tools/
│   ├── index.ts              # Tool registry, dispatcher, and ToolResult/ToolExecutor types
│   ├── read.ts               # File reading with line ranges, binary detection, size limits
│   ├── write.ts              # File creation/overwrite with diff output
│   ├── edit.ts               # Surgical search/replace (must match exactly once)
│   ├── bash.ts               # Shell execution with timeout and output truncation
│   ├── grep.ts               # Pattern search (spawns system grep, excludes common dirs)
│   └── find.ts               # Directory traversal with ignore patterns and glob matching
├── session/
│   ├── storage.ts            # Session persistence as JSON files (YYYYMMDD_HHMMSS.json)
│   └── history.ts            # Message-to-display conversion and conversation summary
└── tui/
    └── app.ts                # Terminal UI: REPL loop, spinner management, event handling
```

## Architecture

### Request Flow

1. `cli.ts` parses args with Commander, creates `TUIApp`, calls `run()`
2. `TUIApp` creates `AgentSession`, checks LM Studio connection, enters REPL loop
3. User input goes to `AgentSession.prompt()` which runs the agent loop
4. Agent loop: stream LLM response -> parse tool calls -> execute tools -> add results to history -> repeat until no more tool calls
5. Events (text deltas, tool starts/ends, errors) are emitted to `TUIApp` for display

### Key Patterns

- **Tool-use loop:** The agent iterates: LLM streams a response with tool calls -> tools execute -> results added to message history -> LLM continues. Stops when LLM returns no tool calls.
- **Streaming:** LM Studio responses use Server-Sent Events (SSE). The client yields `ChatCompletionChunk` objects via async generator.
- **Event-driven UI:** `AgentEvents` interface with callbacks: `onTextDelta`, `onToolCallStart`, `onToolCallEnd`, `onError`, `onComplete`.
- **Read-only mode:** Filters tool list to only `[read, grep, find]` via `getReadOnlyTools()`.
- **Context compaction:** When message history reaches 80% of context window, keeps system prompt + most recent messages fitting in 60% of window.
- **Session auto-save:** Messages saved to `~/.richcode/sessions/<id>.json` after each prompt completes.

### Tool System

Each tool exports:
- A `ToolDefinition` (JSON schema for the LLM)
- An `execute<Tool>` async function: `(args, cwd, config) => Promise<ToolResult>`

`ToolResult` has `{ success: boolean, output: string, error?: string }`.

Tools are registered in `src/tools/index.ts` with a name-to-executor map.

### Configuration

- **Default config** is defined inline in `src/config.ts` (also mirrored in `config/default.json`)
- **User config** at `~/.richcode/config.json` merges over defaults (shallow merge)
- Key settings: LM Studio URL/model, agent temperature/maxTokens/contextWindow, bash timeout, max file size, session directory, UI options

### Message Format (OpenAI-compatible)

```typescript
interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];     // assistant messages requesting tool use
  tool_call_id?: string;       // tool result messages
}
```

## Important Implementation Details

- The LM Studio client uses the OpenAI-compatible `/v1/chat/completions` endpoint with streaming
- Model auto-discovery: if no model specified, picks the first model from `/v1/models`
- The edit tool requires search text to match **exactly once** in the file; fails if 0 or >1 matches
- Bash tool has configurable timeout (default 30s), output truncated at 50KB
- Read tool checks for binary files (null bytes in first 8KB) and enforces max file size (default 100KB)
- Grep tool spawns system `grep -rnE` and excludes node_modules, .git, dist, build, .next, __pycache__
- Find tool ignores hidden files (dotfiles) and common build/dependency directories
- Token estimation is approximate: `Math.ceil(text.length / 4)`
- In-app commands: `/clear` (reset history), `/exit` or `/quit` (quit), `/help` (show commands)
- Ctrl+C during processing aborts the current agent loop; Ctrl+C when idle exits the app
- Ctrl+D exits the app (readline close)

## No Tests

There is currently no test suite. No test framework is configured.

## Model Configuration

richcode supports two model types:
- **long-context**: The primary model for coding tasks, file operations, and tool usage. Should have a large context window (32K+ tokens recommended). Examples: Qwen-2.5-Coder-32B, Claude Sonnet, GPT-4.
- **reasoning**: Optional model for generating execution plans before tasks. Should be fast at reasoning. Examples: DeepSeek-R1, o1-mini, Claude Opus.

The reasoning model is used ONLY for the planning step (via the planning extension). All actual coding work uses the long-context model.

## Git

- Main branch: `main`
- Current branch: `feature/add-reasoning-model`
