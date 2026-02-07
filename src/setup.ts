import { createInterface } from "readline";
import { writeFileSync, mkdirSync, existsSync } from "fs";
import { join } from "path";
import chalk from "chalk";
import {
  getConfigDir,
  getModelsJsonPath,
  saveConfig,
  loadConfig,
  type ModelConfig,
} from "./config.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function ask(rl: ReturnType<typeof createInterface>, question: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(question, (answer) => resolve(answer.trim()));
  });
}

/**
 * Interactive arrow-key selector.
 * Renders a list of options, highlights the current selection, and
 * returns the chosen item when the user presses Enter.
 */
async function selectWithArrows<T extends string>(
  items: T[],
  label: string
): Promise<T> {
  return new Promise((resolve) => {
    let selected = 0;

    const render = () => {
      // Move cursor up to overwrite previous render (skip on first render)
      if (rendered) {
        process.stdout.write(`\x1b[${items.length}A`);
      }
      items.forEach((item, i) => {
        const cursor = i === selected ? chalk.cyan("❯") : " ";
        const text = i === selected ? chalk.cyan(item) : chalk.dim(item);
        process.stdout.write(`\x1b[2K    ${cursor} ${text}\n`);
      });
    };

    let rendered = false;
    console.log(label);
    render();
    rendered = true;

    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    const wasPaused = stdin.isPaused();
    stdin.setRawMode(true);
    stdin.resume();

    const restore = () => {
      stdin.setRawMode(wasRaw ?? false);
      if (wasPaused) stdin.pause();
    };

    const onData = (key: Buffer) => {
      const s = key.toString();

      // Up arrow or k
      if (s === "\x1b[A" || s === "k") {
        selected = (selected - 1 + items.length) % items.length;
        render();
      }
      // Down arrow or j
      else if (s === "\x1b[B" || s === "j") {
        selected = (selected + 1) % items.length;
        render();
      }
      // Enter
      else if (s === "\r" || s === "\n") {
        stdin.removeListener("data", onData);
        restore();
        console.log();
        resolve(items[selected]);
      }
      // Ctrl+C
      else if (s === "\x03") {
        stdin.removeListener("data", onData);
        restore();
        process.exit(0);
      }
    };

    stdin.on("data", onData);
  });
}

async function fetchModels(baseUrl: string): Promise<string[]> {
  try {
    const res = await fetch(`${baseUrl}/models`);
    if (!res.ok) return [];
    const data = (await res.json()) as { data?: Array<{ id: string }> };
    return (data.data ?? []).map((m) => m.id);
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Model selection helper
// ---------------------------------------------------------------------------

interface ModelSelection {
  modelId: string;
  provider: string;
  providerUrl?: string;
}

async function selectModel(
  availableModels: string[],
  provider: string,
  providerUrl: string | undefined,
  purpose: string
): Promise<ModelSelection | null> {
  if (availableModels.length === 0) {
    return null;
  }

  const selected = await selectWithArrows(
    availableModels,
    chalk.green(`\n  Select model for ${purpose}:\n`)
  );

  return { modelId: selected, provider, providerUrl };
}

// ---------------------------------------------------------------------------
// Provider-specific flows
// ---------------------------------------------------------------------------

async function setupLocalProvider(
  rl: ReturnType<typeof createInterface>,
  provider: string,
  defaultUrl: string,
  displayName: string
): Promise<ModelConfig[]> {
  const urlAnswer = await ask(rl, chalk.cyan(`  ${displayName} URL [${defaultUrl}]: `));
  const baseUrl = urlAnswer || defaultUrl;

  console.log(chalk.dim(`\n  Discovering models from ${displayName}...`));
  const models = await fetchModels(baseUrl);

  if (models.length === 0) {
    console.log(
      chalk.yellow(
        `\n  No models found. Make sure ${displayName} is running with a model loaded.`
      )
    );
    console.log(chalk.yellow("  Aborting setup.\n"));
    return [];
  }

  const configuredModels: ModelConfig[] = [];

  // Step 1: Select long-context model (for coding tasks)
  console.log(chalk.bold("\n  Step 1: Configure long-context model\n"));
  console.log(chalk.dim("  This model handles coding tasks, file operations, and tool usage."));
  console.log(chalk.dim("  Recommended: Models with large context windows (32K+ tokens)\n"));
  const defaultModel = await selectModel(models, provider, baseUrl, "long-context (coding)");

  if (!defaultModel) {
    console.log(chalk.red("  No model selected. Aborting setup."));
    return [];
  }

  configuredModels.push({
    id: defaultModel.modelId,
    type: "long-context",
    provider: defaultModel.provider,
    providerUrl: defaultModel.providerUrl,
  });

  // Step 2: Optionally configure reasoning model
  console.log(chalk.bold("\n  Step 2: Configure reasoning model (optional)\n"));
  console.log(chalk.dim("  This model generates execution plans before coding tasks."));
  console.log(chalk.dim("  Recommended: Fast reasoning models (DeepSeek-R1, o1-mini, etc.)\n"));
  const setupReasoning = await ask(
    rl,
    chalk.cyan("  Configure a separate reasoning model? [y/N]: ")
  );

  if (setupReasoning.toLowerCase() === "y" || setupReasoning.toLowerCase() === "yes") {
    // Check if user wants to use the same URL for reasoning model
    const sameUrl = await ask(
      rl,
      chalk.cyan(`  Use same URL for reasoning model? [Y/n]: `)
    );

    let reasoningUrl = baseUrl;
    let reasoningModels = models;

    if (sameUrl.toLowerCase() === "n" || sameUrl.toLowerCase() === "no") {
      const newUrl = await ask(rl, chalk.cyan(`  Reasoning model URL [${defaultUrl}]: `));
      reasoningUrl = newUrl || defaultUrl;

      if (reasoningUrl !== baseUrl) {
        console.log(chalk.dim("\n  Discovering models from reasoning endpoint..."));
        reasoningModels = await fetchModels(reasoningUrl);
        if (reasoningModels.length === 0) {
          console.log(chalk.yellow("  No models found at reasoning endpoint. Skipping."));
          reasoningModels = [];
        }
      }
    }

    // Filter out the default model from options (user might want same model, but show others first)
    const otherModels = reasoningModels.filter((m) => m !== defaultModel.modelId);
    const reasoningOptions = [...otherModels, defaultModel.modelId]; // Add default at end as option

    const reasoningModel = await selectModel(
      reasoningOptions,
      provider,
      reasoningUrl,
      "reasoning/planning"
    );

    if (reasoningModel && reasoningModel.modelId !== defaultModel.modelId) {
      configuredModels.push({
        id: reasoningModel.modelId,
        type: "reasoning",
        provider: reasoningModel.provider,
        providerUrl: reasoningModel.providerUrl,
      });
      console.log(chalk.green(`\n  Reasoning model configured: ${reasoningModel.modelId}`));
    } else if (reasoningModel) {
      console.log(chalk.dim("\n  Using same model for reasoning (no separate config needed)."));
    }
  } else {
    console.log(chalk.dim("  Skipping reasoning model setup (will use long-context model for planning)."));
  }

  // Write models.json for pi-ai compatibility
  const allModelIds = configuredModels.map((m) => m.id);
  writeModelsJson(provider, baseUrl, allModelIds);

  return configuredModels;
}

// ---------------------------------------------------------------------------
// File writers
// ---------------------------------------------------------------------------

function writeModelsJson(provider: string, baseUrl: string, modelIds: string[]): void {
  const configDir = getConfigDir();
  if (!existsSync(configDir)) {
    mkdirSync(configDir, { recursive: true });
  }

  const modelsArray = modelIds.map((id) => ({ id, name: id }));

  const data = {
    providers: {
      [provider]: {
        apiKey: provider,
        baseUrl,
        api: "openai-completions",
        models: modelsArray,
      },
    },
  };

  writeFileSync(getModelsJsonPath(), JSON.stringify(data, null, 2));
  console.log(chalk.dim(`  Wrote ${getModelsJsonPath()}`));
}

function saveSetupConfigFromModels(models: ModelConfig[]): void {
  const config = loadConfig();
  config.models = models;
  saveConfig(config);
  console.log(chalk.dim(`  Wrote ${join(getConfigDir(), "config.json")}`));
}

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

export async function runSetup(): Promise<void> {
  console.log(chalk.bold("\n  rickode setup\n"));

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const providers = ["lm-studio", "ollama"] as const;
    const provider = await selectWithArrows(
      [...providers],
      "  Select your local LLM provider:\n"
    );

    console.log(chalk.dim(`\n  Using provider: ${provider}\n`));

    let configuredModels: ModelConfig[];

    if (provider === "lm-studio") {
      configuredModels = await setupLocalProvider(rl, "lm-studio", "http://127.0.0.1:1234/v1", "LM Studio");
    } else {
      configuredModels = await setupLocalProvider(rl, "ollama", "http://127.0.0.1:11434/v1", "Ollama");
    }

    if (configuredModels.length > 0) {
      saveSetupConfigFromModels(configuredModels);

      // Summary
      console.log(chalk.bold("\n  Configuration summary:\n"));
      configuredModels.forEach((m) => {
        const typeLabel = m.type === "reasoning"
          ? "reasoning (planning)"
          : "long-context (coding)";
        console.log(`    • ${m.id} [${typeLabel}]`);
      });

      console.log(
        chalk.green("\n  Setup complete! Run `rickode` to start.\n")
      );
    }
  } finally {
    rl.close();
  }
}
