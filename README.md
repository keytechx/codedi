# RicKode

A lightweight, terminal-based AI coding agent powered by local LLMs.

```
  █████   ██        ██  ██            ██
  ██  ██            ██ ██             ██
  █████   ██  ████  ████    ████   █████   ████
  ██ ██   ██  ██    ██ ██   ██  ██  ██ ██  █████
  ██  ██  ██  ████  ██  ██   ████   █████  ████

  Type a message to start. Use / for commands.
```

<p align="center">
  <em>Local AI coding assistant with tool use, persistence, and a clean terminal UI</em>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/wiki/mariozechner/pi-coding-agent/assets/rickode-demo.gif" alt="Demo">
</p>

## Features

- 🚀 **Terminal-native UI** with syntax highlighting and markdown rendering
- 💻 **Local LLM support** via [LM Studio](https://lmstudio.ai/) and [Ollama](https://ollama.com/)
- 🔒 **Fully offline** - your code never leaves your machine
- 🛠️ **Tool use** - read files, write code, execute commands
- 🔁 **Interactive sessions** with persistent conversation history
- 📚 **Codebase navigation** - grep, find files, directory traversal

## Installation

Prerequisites: Node.js 18+, Git

```bash
# Clone with submodules
git clone --recurse-submodules https://github.com/keytechx/rickode.git
cd rickode

# Install dependencies (automatically builds pi-mono submodule)
npm install
npm run build
npm link
```

> If you already cloned without `--recurse-submodules`, run:
> ```bash
> git submodule update --init --recursive
> ```

## Quick Start

### Setting Up Your LLM Provider

Run the setup wizard to configure your local LLM provider:

```bash
rickode setup
```

#### LM Studio

1. [Download and install LM Studio](https://lmstudio.ai/)
2. Load a model from the LM Studio model hub
3. Start the local server (default: `http://127.0.0.1:1234`)
4. Run `rickode setup` and select LM Studio
5. Select your loaded model from the list

#### Ollama

1. [Download and install Ollama](https://ollama.com/)
2. Pull a model (e.g. `ollama pull qwen2.5-coder:32b`)
3. Ollama runs automatically on `http://127.0.0.1:11434`
4. Run `rickode setup` and select Ollama
5. Select your pulled model from the list

### Starting a Session

Once configured:

```bash
rickode                    # Start interactive session
rickode -m <model-id>      # Use a specific model
rickode --continue         # Continue last session
rickode -r                 # Read-only mode (no writes)
```

## CLI Options

| Option | Description |
|--------|-------------|
| `-m, --model <id>` | Specify model ID (overrides config) |
| `-P, --provider <name>` | LLM provider: `lm-studio`, `ollama` |
| `-u, --url <url>` | API endpoint URL (for custom server address) |
| `-p, --print <prompt>` | One-shot mode: print response and exit |
| `-c, --continue` | Continue last session |
| `-r, --readonly` | Read-only mode (no write/bash tools) |
| `--no-planning` | Disable automatic planning step |

## Available Commands

Inside an interactive session, use these slash commands:

| Command | Description |
|---------|-------------|
| `/exit` | Exit rickode |
| `/clear` | Clear conversation and start fresh |
| `/settings` | Open settings menu |
| `/compact` | Manually compact the session context |
| `/resume` | Resume a different session |
| `/reload` | Reload extensions, skills, prompts, and themes |

## How It Works

### Tool Capabilities

rickode can use the following tools automatically when needed:

|  Tool  | Description |
|--------|-------------|
| `read` | Read file contents with line number ranges |
| `write`| Create or overwrite files with diff preview |
| `edit` | Surgical search-and-replace (must match exactly once) |
| `bash` | Execute shell commands in current directory |
| `grep` | Pattern search across codebase (excludes node_modules, .git, etc.) |
| `find` | Directory traversal with glob pattern matching |

### Session Persistence

Conversations are saved automatically to `~/.rickode/sessions/` as JSON files.

### Context Window Management

The agent automatically manages context by:
- Estimating tokens (~4 characters = 1 token)
- Compressing history when approaching context limits
- Keeping system prompt + most relevant messages

## Configuration

Config is stored in `~/.rickode/config.json`:

```json
{
  "models": [
    {
      "id": "qwen3-coder-next-mlx",
      "type": "long-context",
      "provider": "lm-studio",
      "providerUrl": "http://127.0.0.1:1234/v1"
    },
    {
      "id": "openai/gpt-oss-20b",
      "type": "reasoning",
      "provider": "lm-studio",
      "providerUrl": "http://127.0.0.1:1234/v1"
    }
  ]
}
```

### Configuration Options

| Field         | Description |
|---------------|-------------|
| `models`      | Array of model configurations (required) |
| `id`          | Model identifier from LM Studio or Ollama |
| `type`        | `"long-context"` for coding, `"reasoning"` for planning (optional) |
| `provider`    | Provider name: `lm-studio` or `ollama` |
| `providerUrl` | API endpoint URL (uses provider default if omitted) |

### Model Types

- **long-context**: Primary model for coding tasks, file operations, and tool usage. Should have a large context window (32K+ tokens recommended). Examples: Qwen-2.5-Coder-32B, DeepSeek-Coder-V2.
- **reasoning**: Optional model for generating execution plans before tasks. Should be fast at reasoning. Examples: DeepSeek-R1, QwQ.

### LM Studio Setup

1. Download and install [LM Studio](https://lmstudio.ai/)
2. Load a model from the LM Studio model hub
3. Start the local server on port 1234 (default)
4. Run `rickode setup` or manually edit `config.json`

### Ollama Setup

1. Download and install [Ollama](https://ollama.com/)
2. Pull a model: `ollama pull <model-name>`
3. Ollama serves on port 11434 by default
4. Run `rickode setup` or manually edit `config.json`

## Environment

```
~/.rickode/
├── config.json       # Provider/model settings
├── models.json       # Local model registry
├── sessions/         # Conversation history
└── extensions/       # Custom agent extensions
```

## License

MIT
