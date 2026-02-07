import { homedir } from "os";
import { join } from "path";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs";

export type ModelType = "long-context" | "reasoning";

export interface ModelConfig {
  id: string;
  type: ModelType;
  provider: string;
  providerUrl?: string;
}

export interface RickodeConfig {
  models: ModelConfig[];
}

const defaultConfig: RickodeConfig = {
  models: [],
};

export function getConfigDir(): string {
  return join(homedir(), ".rickode");
}

export function getConfigPath(): string {
  return join(getConfigDir(), "config.json");
}

export function loadConfig(): RickodeConfig {
  const configPath = getConfigPath();

  if (existsSync(configPath)) {
    try {
      const data = readFileSync(configPath, "utf-8");
      const userConfig = JSON.parse(data);
      return { ...defaultConfig, ...userConfig };
    } catch {
      return defaultConfig;
    }
  }

  return defaultConfig;
}

/**
 * Get a model by type from the config.
 * Returns undefined if no model of that type is configured.
 */
export function getModelByType(
  config: RickodeConfig,
  type: ModelType
): ModelConfig | undefined {
  return config.models.find((m) => m.type === type);
}

/**
 * Get the long-context model from config.
 * Falls back to first model if no explicit long-context model is set.
 */
export function getDefaultModel(config: RickodeConfig): ModelConfig | undefined {
  return getModelByType(config, "long-context") || config.models[0];
}

/**
 * Get the reasoning model from config.
 * Falls back to default model if no reasoning model is configured.
 */
export function getReasoningModel(
  config: RickodeConfig
): ModelConfig | undefined {
  return getModelByType(config, "reasoning") || getDefaultModel(config);
}

export function getModelsJsonPath(): string {
  return join(getConfigDir(), "models.json");
}

export function modelsJsonExists(): boolean {
  return existsSync(getModelsJsonPath());
}

export function saveConfig(config: RickodeConfig): void {
  const configDir = getConfigDir();

  if (!existsSync(configDir)) {
    mkdirSync(configDir, { recursive: true });
  }

  writeFileSync(getConfigPath(), JSON.stringify(config, null, 2));
}
