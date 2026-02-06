import chalk from "chalk";
import {
  InteractiveMode,
  runPrintMode,
  type AgentSession,
} from "@mariozechner/pi-coding-agent";

export interface AppOptions {
  session: AgentSession;
  print?: string;
  readonly?: boolean;
  modelFallbackMessage?: string;
}

export async function runApp(options: AppOptions): Promise<void> {
  const { session, print: printPrompt, readonly: isReadonly } = options;

  if (isReadonly) {
    console.log(chalk.yellow("  Mode: read-only (no write/bash tools)"));
  }

  if (printPrompt) {
    // One-shot mode: print response and exit
    await runPrintMode(session, {
      mode: "text",
      initialMessage: printPrompt,
    });
    return;
  }

  // Interactive mode
  const interactive = new InteractiveMode(session, {
    modelFallbackMessage: options.modelFallbackMessage,
  });
  await interactive.init();
  await interactive.run();
}
