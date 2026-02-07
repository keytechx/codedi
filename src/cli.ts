#!/usr/bin/env node

import { Command } from "commander";
import chalk from "chalk";
import {
  loadConfig,
  modelsJsonExists,
  getDefaultModel,
  getReasoningModel,
} from "./config.js";
import { resolveModel } from "./models.js";
import { createSession } from "./agent.js";
import { runApp } from "./tui/app.js";
import { runSetup } from "./setup.js";

const DEFAULT_PROVIDER_URLS: Record<string, string> = {
  "lm-studio": "http://127.0.0.1:1234/v1",
  "ollama": "http://127.0.0.1:11434/v1",
};

const program = new Command();

program
  .name("rickode")
  .description(
    "A lightweight, terminal-based AI coding agent powered by LLMs"
  )
  .version("0.2.0")
  .option("-m, --model <model>", "Model name/ID (overrides config)")
  .option(
    "-P, --provider <provider>",
    "LLM provider (lm-studio, ollama)"
  )
  .option("-u, --url <url>", "API endpoint URL (for lm-studio/ollama)")
  .option("-c, --continue", "Continue the last session")
  .option("-r, --readonly", "Read-only mode (no write/bash tools)")
  .option("-p, --print <prompt>", "One-shot mode: print response and exit")
  .option("--no-planning", "Disable automatic planning step")
  .action(async (options) => {
    const config = loadConfig();
    const defaultModelConfig = getDefaultModel(config);
    const reasoningModelConfig = getReasoningModel(config);

    // First-run hint: if no models configured and no explicit provider/model flags
    const hasConfiguredModels = config.models.length > 0;
    if (!modelsJsonExists() && !hasConfiguredModels && !options.provider && !options.model) {
      console.log(
        chalk.yellow(
          "\n  No models configured. Run `rickode setup` to get started.\n"
        )
      );
      process.exit(1);
    }

    // Resolve default (coding) model - CLI options override config
    const provider = options.provider || defaultModelConfig?.provider || "lm-studio";
    const modelId = options.model || defaultModelConfig?.id || undefined;
    const url = options.url || defaultModelConfig?.providerUrl || undefined;

    try {
      const model = await resolveModel({ provider, modelId, url });

      // Resolve reasoning model from config (if different from default)
      let reasoningModel: { baseUrl: string; modelId: string } | undefined;
      if (
        reasoningModelConfig &&
        reasoningModelConfig.id !== defaultModelConfig?.id
      ) {
        reasoningModel = {
          baseUrl: reasoningModelConfig.providerUrl || DEFAULT_PROVIDER_URLS[reasoningModelConfig.provider] || DEFAULT_PROVIDER_URLS["lm-studio"],
          modelId: reasoningModelConfig.id,
        };
      }

      const { session, modelFallbackMessage } = await createSession({
        model,
        cwd: process.cwd(),
        readonly: options.readonly,
        continueSession: options.continue,
        disablePlanning: !options.planning || !!options.print,
        reasoningModel,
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
