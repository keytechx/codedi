import { homedir } from "os";
import { join } from "path";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs";

export interface RikCodeConfig {
  provider: string;
  lmstudioUrl: string;
  model: string | null;
}

const defaultConfig: RikCodeConfig = {
  provider: "lm-studio",
  lmstudioUrl: "http://127.0.0.1:1234/v1",
  model: null,
};

export function getConfigDir(): string {
  return join(homedir(), ".rikcode");
}

export function getConfigPath(): string {
  return join(getConfigDir(), "config.json");
}

export function loadConfig(): RikCodeConfig {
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

export function saveConfig(config: RikCodeConfig): void {
  const configDir = getConfigDir();

  if (!existsSync(configDir)) {
    mkdirSync(configDir, { recursive: true });
  }

  writeFileSync(getConfigPath(), JSON.stringify(config, null, 2));
}
