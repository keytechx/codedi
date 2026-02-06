import { createInterface } from "readline";
import { readFileSync, writeFileSync, chmodSync, mkdirSync, existsSync } from "fs";
import { join } from "path";
import chalk from "chalk";
import {
  getConfigDir,
  getModelsJsonPath,
  saveConfig,
  loadConfig,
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
// Provider-specific flows
// ---------------------------------------------------------------------------

async function setupLMStudio(rl: ReturnType<typeof createInterface>): Promise<void> {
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
    const manual = await ask(rl, chalk.cyan("  Enter a model ID manually: "));
    if (!manual) {
      console.log(chalk.red("  No model specified. Aborting setup."));
      return;
    }
    writeModelsJson(baseUrl, [manual]);
    saveSetupConfig("lm-studio", baseUrl, manual);
    return;
  }

  console.log(chalk.green(`\n  Found ${models.length} model(s):\n`));
  models.forEach((m, i) => {
    console.log(`    ${chalk.bold(String(i + 1))}. ${m}`);
  });

  const selection = await ask(
    rl,
    chalk.cyan(`\n  Select models (comma-separated numbers, or Enter for all): `)
  );

  let selected: string[];
  if (!selection) {
    selected = models;
  } else {
    const indices = selection.split(",").map((s) => parseInt(s.trim(), 10) - 1);
    selected = indices
      .filter((i) => i >= 0 && i < models.length)
      .map((i) => models[i]);
    if (selected.length === 0) {
      console.log(chalk.yellow("  Invalid selection, using all models."));
      selected = models;
    }
  }

  writeModelsJson(baseUrl, selected);
  saveSetupConfig("lm-studio", baseUrl, selected[0]);

  console.log(chalk.green(`\n  Configured ${selected.length} model(s) for LM Studio.`));
}

async function setupCloudProvider(
  rl: ReturnType<typeof createInterface>,
  provider: string
): Promise<void> {
  const apiKey = await ask(rl, chalk.cyan(`  ${provider} API key: `));
  if (!apiKey) {
    console.log(chalk.red("  No API key provided. Aborting setup."));
    return;
  }

  const model = await ask(
    rl,
    chalk.cyan(`  Model ID (or Enter to use provider default): `)
  );

  writeAuthJson(provider, apiKey);
  saveSetupConfig(provider, undefined, model || undefined);

  console.log(chalk.green(`\n  ${provider} configured successfully.`));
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

function saveSetupConfig(
  provider: string,
  url?: string,
  model?: string
): void {
  const config = loadConfig();
  config.provider = provider;
  if (url) config.lmstudioUrl = url;
  if (model) config.model = model;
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

    if (provider === "lm-studio") {
      await setupLMStudio(rl);
    } else {
      await setupCloudProvider(rl, provider);
    }

    console.log(
      chalk.green("\n  Setup complete! Run `rickode` to start.\n")
    );
  } finally {
    rl.close();
  }
}
