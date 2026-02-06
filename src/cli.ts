#!/usr/bin/env node

import { Command } from "commander";
import { TUIApp } from "./tui/app.js";

const program = new Command();

program
  .name("mini-code")
  .description("A lightweight, terminal-based AI coding agent powered by local LLMs via LM Studio")
  .version("0.1.0")
  .option("-m, --model <model>", "Specify the model to use")
  .option("-u, --url <url>", "LM Studio API endpoint (default: http://127.0.0.1:1234/v1)")
  .option("-c, --continue", "Continue the last session")
  .option("-r, --readonly", "Read-only mode (no write/bash tools)")
  .option("-p, --print <prompt>", "One-shot mode: print response and exit")
  .action(async (options) => {
    const app = new TUIApp({
      model: options.model,
      url: options.url,
      continue_session: options.continue,
      readonly: options.readonly,
      print: options.print,
    });

    await app.run();
  });

program.parse();
