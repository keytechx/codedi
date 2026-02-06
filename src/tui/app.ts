import * as readline from "readline";
import chalk from "chalk";
import ora, { Ora } from "ora";
import { AgentSession, AgentEvents } from "../agent/agent-session.js";
import { MiniCodeConfig, loadConfig, ensureDirectories } from "../config.js";
import { saveSession, getLatestSession } from "../session/storage.js";

// Meaningful thinking messages
const THINKING_MESSAGES = [
  "Analyzing the request...",
  "Considering the best approach...",
  "Processing your input...",
  "Working on it...",
  "Thinking through the problem...",
  "Evaluating options...",
  "Formulating a response...",
  "Understanding the context...",
  "Reviewing the details...",
  "Preparing my response...",
  "Looking into this...",
  "Examining the situation...",
  "Figuring out the solution...",
  "Piecing things together...",
  "Connecting the dots...",
  "Crafting a response...",
  "Reasoning through this...",
  "Assessing the request...",
  "Gathering my thoughts...",
  "Working through the logic...",
];

function getRandomThinkingMessage(): string {
  return THINKING_MESSAGES[Math.floor(Math.random() * THINKING_MESSAGES.length)];
}

interface TUIOptions {
  model?: string;
  url?: string;
  continue_session?: boolean;
  readonly?: boolean;
  print?: string;
}

export class TUIApp {
  private config: MiniCodeConfig;
  private session: AgentSession | null = null;
  private sessionId: string | null = null;
  private rl: readline.Interface | null = null;
  private spinner: Ora | null = null;
  private cwd: string;
  private options: TUIOptions;
  private isProcessing: boolean = false;

  constructor(options: TUIOptions = {}) {
    this.config = loadConfig();
    this.cwd = process.cwd();
    this.options = options;

    if (options.url) {
      this.config.lmstudio.baseUrl = options.url;
    }
    if (options.model) {
      this.config.lmstudio.model = options.model;
    }

    ensureDirectories(this.config);
  }

  async run(): Promise<void> {
    this.session = new AgentSession(this.config, this.cwd, this.options.readonly);

    console.log(chalk.gray("\nConnecting to LM Studio..."));
    const status = await this.session.checkConnection();

    if (!status.ok) {
      console.error(chalk.red(`\nError: ${status.error}`));
      console.log(chalk.gray("\nMake sure LM Studio is running with a model loaded."));
      console.log(chalk.gray(`Expected endpoint: ${this.config.lmstudio.baseUrl}`));
      process.exit(1);
    }

    this.printHeader(status.model || "unknown");

    if (this.options.continue_session) {
      const latest = getLatestSession(this.config);
      if (latest) {
        this.sessionId = latest.id;
        const nonSystemMessages = latest.messages.filter((m) => m.role !== "system");
        if (nonSystemMessages.length > 0) {
          console.log(chalk.gray(`\nRestoring session from ${latest.updatedAt}`));
          console.log(chalk.gray(`Previous messages: ${nonSystemMessages.length}\n`));
        }
      }
    }

    if (this.options.print) {
      await this.handlePrompt(this.options.print);
      return;
    }

    await this.startInteractiveMode();
  }

  private printHeader(model: string): void {
    console.log();
    console.log(chalk.bold.cyan("  richcode"));
    console.log(chalk.gray(`  Model: ${model}`));
    console.log(chalk.gray(`  Working directory: ${this.cwd}`));
    if (this.options.readonly) {
      console.log(chalk.yellow("  Mode: read-only (no write/bash tools)"));
    }
    console.log(chalk.gray("\n  Type your message. Press Ctrl+C to abort, Ctrl+D to exit."));
    console.log(chalk.gray("  Commands: /clear (reset conversation), /exit (quit)\n"));
  }

  private async startInteractiveMode(): Promise<void> {
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });

    this.rl.on("close", () => {
      console.log(chalk.gray("\n\nGoodbye!"));
      process.exit(0);
    });

    process.on("SIGINT", () => {
      if (this.isProcessing) {
        this.stopSpinner();
        this.session?.abort();
        console.log(chalk.yellow("\n\nAborted."));
        this.isProcessing = false;
        this.promptUser();
      } else {
        console.log(chalk.gray("\n\nGoodbye!"));
        process.exit(0);
      }
    });

    this.promptUser();
  }

  private promptUser(): void {
    this.rl?.question(chalk.green("\n> "), async (input) => {
      const trimmed = input.trim();

      if (!trimmed) {
        this.promptUser();
        return;
      }

      if (trimmed.startsWith("/")) {
        await this.handleCommand(trimmed);
        this.promptUser();
        return;
      }

      await this.handlePrompt(trimmed);
      this.promptUser();
    });
  }

  private async handleCommand(command: string): Promise<void> {
    switch (command.toLowerCase()) {
      case "/clear":
        this.session?.clearHistory();
        this.sessionId = null;
        console.log(chalk.gray("\nConversation cleared."));
        break;

      case "/exit":
      case "/quit":
        console.log(chalk.gray("\nGoodbye!"));
        process.exit(0);

      case "/help":
        console.log(chalk.gray("\nCommands:"));
        console.log(chalk.gray("  /clear  - Reset conversation history"));
        console.log(chalk.gray("  /exit   - Quit richcode"));
        console.log(chalk.gray("  /help   - Show this help"));
        break;

      default:
        console.log(chalk.yellow(`\nUnknown command: ${command}`));
        console.log(chalk.gray("Type /help for available commands."));
    }
  }

  private startSpinner(text: string): void {
    this.spinner = ora({
      text,
      spinner: "dots",
    }).start();
  }

  private stopSpinner(): void {
    if (this.spinner) {
      this.spinner.clear();
      this.spinner.stop();
      this.spinner = null;
    }
  }

  private updateSpinner(text: string): void {
    if (this.spinner) {
      this.spinner.text = text;
    }
  }

  private succeedSpinner(text: string): void {
    if (this.spinner) {
      this.spinner.succeed(text);
      this.spinner = null;
    }
  }

  private failSpinner(text: string): void {
    if (this.spinner) {
      this.spinner.fail(text);
      this.spinner = null;
    }
  }

  private async handlePrompt(message: string): Promise<void> {
    if (!this.session) return;

    console.log();
    this.isProcessing = true;
    let hasStreamedText = false;
    let currentToolAction = "";

    // Start with thinking spinner
    this.startSpinner(chalk.gray(getRandomThinkingMessage()));

    const events: AgentEvents = {
      onTextDelta: (text) => {
        // Stop spinner before streaming text
        if (!hasStreamedText) {
          this.stopSpinner();
          hasStreamedText = true;
        }
        // Stream text directly
        process.stdout.write(chalk.white(text));
      },

      onToolCallStart: (name, args) => {
        // Update spinner to show action
        currentToolAction = this.getActionText(name, args);
        this.updateSpinner(chalk.cyan(currentToolAction));
      },

      onToolCallEnd: (name, result, success) => {
        // Show completed action
        if (success) {
          this.succeedSpinner(chalk.cyan(currentToolAction));
        } else {
          this.failSpinner(chalk.cyan(currentToolAction));
        }

        // Print tool result
        const preview = this.truncateOutput(result, 400);
        if (preview) {
          console.log(chalk.gray(this.indentText(preview, "  ")));
        }
        console.log();

        // Start new spinner for next thinking phase
        this.startSpinner(chalk.gray(getRandomThinkingMessage()));
        hasStreamedText = false;
      },

      onError: (error) => {
        this.failSpinner(chalk.red("Error"));
        console.error(chalk.red(`${error}`));
      },

      onComplete: () => {
        // Make sure spinner is stopped
        this.stopSpinner();

        // Add newline after streamed text
        if (hasStreamedText) {
          console.log();
        }

        this.isProcessing = false;

        // Auto-save session
        if (this.config.session.autoSave) {
          const messages = this.session?.getMessages() || [];
          const model = this.session?.getModel() || null;
          this.sessionId = saveSession(messages, this.cwd, model, this.config, this.sessionId || undefined);
        }
      },
    };

    try {
      await this.session.prompt(message, events);
    } catch (err) {
      this.failSpinner(chalk.red("Error"));
      console.error(chalk.red(`${err instanceof Error ? err.message : String(err)}`));
      this.isProcessing = false;
    }
  }

  private getActionText(name: string, args: Record<string, unknown>): string {
    switch (name) {
      case "read":
        return `Reading ${args.path || "file"}`;
      case "write":
        return `Writing to ${args.path || "file"}`;
      case "edit":
        return `Editing ${args.path || "file"}`;
      case "bash":
        const cmd = String(args.command || "").slice(0, 50);
        return `Running: ${cmd}${String(args.command || "").length > 50 ? "..." : ""}`;
      case "grep":
        return `Searching for "${args.pattern || ""}"`;
      case "find":
        if (args.pattern) {
          return `Finding files matching ${args.pattern}`;
        }
        return `Listing ${args.path || "current directory"}`;
      default:
        return `${name}`;
    }
  }

  private truncateOutput(output: string, maxLength: number): string {
    if (!output) return "";
    if (output.length <= maxLength) return output;
    return output.slice(0, maxLength) + "\n... (truncated)";
  }

  private indentText(text: string, indent: string): string {
    return text.split("\n").map((line) => indent + line).join("\n");
  }
}
