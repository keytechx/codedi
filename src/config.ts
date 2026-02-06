import { homedir } from "os";
import { join } from "path";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs";

export interface MiniCodeConfig {
  lmstudio: {
    baseUrl: string;
    apiKey: string;
    model: string | null;
  };
  agent: {
    maxTokens: number;
    temperature: number;
    contextWindow: number;
  };
  tools: {
    bashTimeout: number;
    maxFileSize: number;
    allowedCommands: string[] | null;
  };
  session: {
    directory: string;
    autoSave: boolean;
  };
  ui: {
    theme: "dark" | "light";
    showTokenCount: boolean;
    showDiffs: boolean;
  };
}

const defaultConfig: MiniCodeConfig = {
  lmstudio: {
    baseUrl: "http://127.0.0.1:1234/v1",
    apiKey: "lm-studio",
    model: null, // auto-detect
  },
  agent: {
    maxTokens: 4096,
    temperature: 0.3,
    contextWindow: 32768,
  },
  tools: {
    bashTimeout: 30000,
    maxFileSize: 100 * 1024, // 100KB
    allowedCommands: null, // unrestricted
  },
  session: {
    directory: join(homedir(), ".richcode", "sessions"),
    autoSave: true,
  },
  ui: {
    theme: "dark",
    showTokenCount: true,
    showDiffs: true,
  },
};

export function getConfigPath(): string {
  return join(homedir(), ".richcode", "config.json");
}

export function loadConfig(): MiniCodeConfig {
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

export function saveConfig(config: MiniCodeConfig): void {
  const configPath = getConfigPath();
  const configDir = join(homedir(), ".richcode");

  if (!existsSync(configDir)) {
    mkdirSync(configDir, { recursive: true });
  }

  writeFileSync(configPath, JSON.stringify(config, null, 2));
}

export function ensureDirectories(config: MiniCodeConfig): void {
  if (!existsSync(config.session.directory)) {
    mkdirSync(config.session.directory, { recursive: true });
  }
}
