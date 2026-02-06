import { LMStudioClient, LMStudioModel } from "./lmstudio.js";
import { MiniCodeConfig } from "../config.js";

export interface ModelInfo {
  id: string;
  displayName: string;
  contextWindow: number;
  supportsToolCalling: boolean;
}

// Known model configurations
const KNOWN_MODELS: Record<string, Partial<ModelInfo>> = {
  "qwen2.5-coder-32b-instruct": {
    displayName: "Qwen 2.5 Coder 32B",
    contextWindow: 32768,
    supportsToolCalling: true,
  },
  "qwen2.5-32b-instruct": {
    displayName: "Qwen 2.5 32B",
    contextWindow: 32768,
    supportsToolCalling: true,
  },
  "llama-3.1-70b-instruct": {
    displayName: "Llama 3.1 70B",
    contextWindow: 131072,
    supportsToolCalling: true,
  },
  "llama-3.1-8b-instruct": {
    displayName: "Llama 3.1 8B",
    contextWindow: 131072,
    supportsToolCalling: true,
  },
  "mistral-small-24b-instruct": {
    displayName: "Mistral Small 24B",
    contextWindow: 32768,
    supportsToolCalling: true,
  },
  "deepseek-coder-v2-lite-16b": {
    displayName: "DeepSeek Coder V2 Lite 16B",
    contextWindow: 163840,
    supportsToolCalling: true,
  },
};

/**
 * Get model information, using known configurations or defaults
 */
export function getModelInfo(modelId: string): ModelInfo {
  // Normalize model ID for lookup
  const normalizedId = modelId.toLowerCase().replace(/[_\s]/g, "-");

  // Check known models
  for (const [pattern, info] of Object.entries(KNOWN_MODELS)) {
    if (normalizedId.includes(pattern)) {
      return {
        id: modelId,
        displayName: info.displayName || modelId,
        contextWindow: info.contextWindow || 8192,
        supportsToolCalling: info.supportsToolCalling ?? true,
      };
    }
  }

  // Default values for unknown models
  return {
    id: modelId,
    displayName: modelId,
    contextWindow: 8192,
    supportsToolCalling: true, // Assume most modern models support it
  };
}

/**
 * Discover all available models from LM Studio
 */
export async function discoverModels(config: MiniCodeConfig): Promise<ModelInfo[]> {
  const client = new LMStudioClient(config);

  try {
    const response = await fetch(`${config.lmstudio.baseUrl}/models`, {
      headers: {
        Authorization: `Bearer ${config.lmstudio.apiKey}`,
      },
    });

    if (!response.ok) {
      return [];
    }

    const data = (await response.json()) as { data: LMStudioModel[] };

    return data.data.map((model) => getModelInfo(model.id));
  } catch {
    return [];
  }
}

/**
 * Check if a specific model is available
 */
export async function isModelAvailable(
  modelId: string,
  config: MiniCodeConfig
): Promise<boolean> {
  const models = await discoverModels(config);
  return models.some((m) => m.id === modelId);
}
