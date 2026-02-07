import { createInterface } from "readline";
import { readFileSync, writeFileSync, chmodSync, mkdirSync, existsSync } from "fs";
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

async function fetchLMStudioModels(baseUrl: string): Promise<string[]> {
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
  rl: ReturnType<typeof createInterface>,
  availableModels: string[],
  provider: string,
  providerUrl: string | undefined,
  purpose: string
): Promise<ModelSelection | null> {
  if (availableModels.length === 0) {
    const manual = await ask(rl, chalk.cyan(`  Enter model ID for ${purpose}: `));
    if (!manual) {
      return null;
    }
    return { modelId: manual, provider, providerUrl };
  }

  console.log(chalk.green(`\n  Available models for ${purpose}:\n`));
  availableModels.forEach((m, i) => {
    console.log(`    ${chalk.bold(String(i + 1))}. ${m}`);
  });

  const selection = await ask(
    rl,
    chalk.cyan(`\n  Select model for ${purpose} (number): `)
  );

  const idx = parseInt(selection, 10) - 1;
  if (idx >= 0 && idx < availableModels.length) {
    return { modelId: availableModels[idx], provider, providerUrl };
  }

  // If invalid selection, use first model
  console.log(chalk.yellow(`  Invalid selection, using: ${availableModels[0]}`));
  return { modelId: availableModels[0], provider, providerUrl };
}

// ---------------------------------------------------------------------------
// Provider-specific flows
// ---------------------------------------------------------------------------

async function setupLMStudio(rl: ReturnType<typeof createInterface>): Promise<ModelConfig[]> {
  const defaultUrl = "http://127.0.0.1:1234/v1";
  const urlAnswer = await ask(rl, chalk.cyan(`  LM Studio URL [${defaultUrl}]: `));
  const baseUrl = urlAnswer || defaultUrl;

  console.log(chalk.dim("\n  Discovering models from LM Studio..."));
  const models = await fetchLMStudioModels(baseUrl);

  if (models.length === 0) {
    console.log(
      chalk.yellow(
        "  No models found. Make sure LM Studio is running with a model loaded."
      )
    );
  }

  const configuredModels: ModelConfig[] = [];

  // Step 1: Select long-context model (for coding tasks)
  console.log(chalk.bold("\n  Step 1: Configure long-context model\n"));
  console.log(chalk.dim("  This model handles coding tasks, file operations, and tool usage."));
  console.log(chalk.dim("  Recommended: Models with large context windows (32K+ tokens)\n"));
  const defaultModel = await selectModel(rl, models, "lm-studio", baseUrl, "long-context (coding)");

  if (!defaultModel) {
    console.log(chalk.red("  No default model specified. Aborting setup."));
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
    // Check if user wants to use a different URL for reasoning model
    const differentUrl = await ask(
      rl,
      chalk.cyan(`  Use different URL for reasoning model? [y/N]: `)
    );

    let reasoningUrl = baseUrl;
    let reasoningModels = models;

    if (differentUrl.toLowerCase() === "y" || differentUrl.toLowerCase() === "yes") {
      const newUrl = await ask(rl, chalk.cyan(`  Reasoning model URL [${defaultUrl}]: `));
      reasoningUrl = newUrl || defaultUrl;

      if (reasoningUrl !== baseUrl) {
        console.log(chalk.dim("\n  Discovering models from reasoning endpoint..."));
        reasoningModels = await fetchLMStudioModels(reasoningUrl);
        if (reasoningModels.length === 0) {
          console.log(chalk.yellow("  No models found at reasoning endpoint."));
        }
      }
    }

    // Filter out the default model from options (user might want same model, but show others first)
    const otherModels = reasoningModels.filter((m) => m !== defaultModel.modelId);
    const reasoningOptions = [...otherModels, defaultModel.modelId]; // Add default at end as option

    const reasoningModel = await selectModel(
      rl,
      reasoningOptions,
      "lm-studio",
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
  writeModelsJson(baseUrl, allModelIds);

  return configuredModels;
}

async function setupCloudProvider(
  rl: ReturnType<typeof createInterface>,
  provider: string
): Promise<ModelConfig[]> {
  const apiKey = await ask(rl, chalk.cyan(`  ${provider} API key: `));
  if (!apiKey) {
    console.log(chalk.red("  No API key provided. Aborting setup."));
    return [];
  }

  writeAuthJson(provider, apiKey);

  const configuredModels: ModelConfig[] = [];

  // Step 1: Configure long-context model
  console.log(chalk.bold("\n  Step 1: Configure long-context model\n"));
  console.log(chalk.dim("  This model handles coding tasks, file operations, and tool usage."));
  console.log(chalk.dim("  Recommended: Models with large context windows (32K+ tokens)\n"));
  const defaultModelId = await ask(
    rl,
    chalk.cyan("  Long-context model ID (or Enter for provider default): ")
  );

  if (defaultModelId) {
    configuredModels.push({
      id: defaultModelId,
      type: "long-context",
      provider,
    });
  }

  // Step 2: Optionally configure reasoning model
  console.log(chalk.bold("\n  Step 2: Configure reasoning model (optional)\n"));
  console.log(chalk.dim("  This model generates execution plans before coding tasks."));
  console.log(chalk.dim("  Recommended: Fast reasoning models (DeepSeek-R1, o1-mini, etc.)\n"));
  const setupReasoning = await ask(
    rl,
    chalk.cyan("  Configure a separate reasoning model? [y/N]: ")
  );

  if (setupReasoning.toLowerCase() === "y" || setupReasoning.toLowerCase() === "yes") {
    const reasoningModelId = await ask(
      rl,
      chalk.cyan("  Reasoning model ID: ")
    );

    if (reasoningModelId && reasoningModelId !== defaultModelId) {
      configuredModels.push({
        id: reasoningModelId,
        type: "reasoning",
        provider,
      });
      console.log(chalk.green(`\n  Reasoning model configured: ${reasoningModelId}`));
    } else if (reasoningModelId) {
      console.log(chalk.dim("\n  Using same model for reasoning (no separate config needed)."));
    }
  } else {
    console.log(chalk.dim("  Skipping reasoning model setup (will use long-context model for planning)."));
  }

  console.log(chalk.green(`\n  ${provider} configured successfully.`));
  return configuredModels;
}

// ---------------------------------------------------------------------------
// File writers
// ---------------------------------------------------------------------------

function writeModelsJson(baseUrl: string, modelIds: string[]): void {
  const configDir = getConfigDir();
  if (!existsSync(configDir)) {
    mkdirSync(configDir, { recursive: true });
  }

  const modelsArray = modelIds.map((id) => ({ id, name: id }));

  const data = {
    providers: {
      "lm-studio": {
        apiKey: "lm-studio",
        baseUrl,
        api: "openai-completions",
        models: modelsArray,
      },
    },
  };

  writeFileSync(getModelsJsonPath(), JSON.stringify(data, null, 2));
  console.log(chalk.dim(`  Wrote ${getModelsJsonPath()}`));
}

function writeAuthJson(provider: string, apiKey: string): void {
  const configDir = getConfigDir();
  if (!existsSync(configDir)) {
    mkdirSync(configDir, { recursive: true });
  }

  const authPath = join(configDir, "auth.json");

  // Read existing auth if present to preserve other providers
  let existing: Record<string, string> = {};
  try {
    const raw = readFileSync(authPath, "utf-8");
    existing = JSON.parse(raw);
  } catch {
    // ignore
  }

  existing[provider] = apiKey;
  writeFileSync(authPath, JSON.stringify(existing, null, 2));
  chmodSync(authPath, 0o600);
  console.log(chalk.dim(`  Wrote ${authPath} (permissions: 0600)`));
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
    console.log("  Select your LLM provider:\n");
    const providers = ["lm-studio", "anthropic", "openai", "google"];
    providers.forEach((p, i) => {
      const label = i === 0 ? `${p} (default)` : p;
      console.log(`    ${chalk.bold(String(i + 1))}. ${label}`);
    });

    const providerAnswer = await ask(rl, chalk.cyan("\n  Provider [1]: "));
    const providerIdx = providerAnswer ? parseInt(providerAnswer, 10) - 1 : 0;
    const provider =
      providerIdx >= 0 && providerIdx < providers.length
        ? providers[providerIdx]
        : providers[0];

    console.log(chalk.dim(`\n  Using provider: ${provider}\n`));

    let configuredModels: ModelConfig[];

    if (provider === "lm-studio") {
      configuredModels = await setupLMStudio(rl);
    } else {
      configuredModels = await setupCloudProvider(rl, provider);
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
