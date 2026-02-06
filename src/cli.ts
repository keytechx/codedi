#!/usr/bin/env node

import { Command } from "commander";
import chalk from "chalk";
import { loadConfig, modelsJsonExists } from "./config.js";
import { resolveModel } from "./models.js";
import { createSession } from "./agent.js";
import { runApp } from "./tui/app.js";
import { runSetup } from "./setup.js";

const program = new Command();

program
  .name("rickode")
  .description(
    "A lightweight, terminal-based AI coding agent powered by LLMs"
  )
  .version("0.2.0")
  .option("-m, --model <model>", "Model name/ID")
  .option(
    "-P, --provider <provider>",
    "LLM provider (lm-studio, anthropic, openai, google, etc.)"
  )
  .option("-u, --url <url>", "API endpoint URL (for lm-studio/custom providers)")
  .option("-c, --continue", "Continue the last session")
  .option("-r, --readonly", "Read-only mode (no write/bash tools)")
  .option("-p, --print <prompt>", "One-shot mode: print response and exit")
  .action(async (options) => {
    const config = loadConfig();

    // First-run hint: if no models.json and no explicit provider/model flags
    if (!modelsJsonExists() && !options.provider && !options.model) {
      console.log(
        chalk.yellow(
          "\n  No models configured. Run `rickode setup` to get started.\n"
        )
      );
      process.exit(1);
    }

    const provider = options.provider || config.provider || "lm-studio";
    const modelId = options.model || config.model || undefined;
    const url = options.url || config.lmstudioUrl || undefined;

    try {
      const model = await resolveModel({ provider, modelId, url });

      const { session, modelFallbackMessage } = await createSession({
        model,
        cwd: process.cwd(),
        readonly: options.readonly,
        continueSession: options.continue,
      });

      await runApp({
        session,
        print: options.print,
        readonly: options.readonly,
        modelFallbackMessage,
      });
    } catch (err) {
      console.error(
        chalk.red(
          `\nError: ${err instanceof Error ? err.message : String(err)}`
        )
      );
      process.exit(1);
    }
  });

program
  .command("setup")
  .description("Interactive setup wizard to configure your LLM provider")
  .action(async () => {
    try {
      await runSetup();
    } catch (err) {
      console.error(
        chalk.red(
          `\nError: ${err instanceof Error ? err.message : String(err)}`
        )
      );
      process.exit(1);
    }
  });

program.parse();
