import type { Model } from "@mariozechner/pi-ai";
import { getModel, getModels } from "@mariozechner/pi-ai";

/**
 * Create a Model object for an LM Studio model.
 * Uses the openai-completions API since LM Studio is OpenAI-compatible.
 */
export function createLMStudioModel(
  id: string,
  baseUrl: string,
  contextWindow: number = 128000,
  maxTokens: number = 16384
): Model<"openai-completions"> {
  return {
    id,
    name: id,
    api: "openai-completions",
    provider: "lm-studio",
    baseUrl,
    reasoning: false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow,
    maxTokens,
    compat: {
      supportsStore: false,
      supportsDeveloperRole: false,
      supportsReasoningEffort: false,
      supportsUsageInStreaming: false,
      maxTokensField: "max_tokens",
      requiresToolResultName: false,
      requiresAssistantAfterToolResult: false,
    },
  };
}

/**
 * Auto-discover the first loaded model from LM Studio.
 */
export async function discoverLMStudioModel(
  baseUrl: string
): Promise<string | null> {
  try {
    const res = await fetch(`${baseUrl}/models`);
    if (!res.ok) return null;
    const data = (await res.json()) as { data?: Array<{ id: string }> };
    if (data.data && data.data.length > 0) {
      return data.data[0].id;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Resolve a model based on provider and model ID.
 *
 * For LM Studio: auto-discovers or uses provided model ID.
 * For cloud providers: uses pi-ai's getModel().
 */
export async function resolveModel(options: {
  provider: string;
  modelId?: string;
  url?: string;
}): Promise<Model<any>> {
  const { provider, modelId, url } = options;

  if (provider === "lm-studio") {
    const baseUrl = url || "http://127.0.0.1:1234/v1";
    let id: string | undefined = modelId;

    if (!id) {
      id = (await discoverLMStudioModel(baseUrl)) ?? undefined;
      if (!id) {
        throw new Error(
          `No models loaded in LM Studio at ${baseUrl}. ` +
            "Make sure LM Studio is running with a model loaded."
        );
      }
    }

    return createLMStudioModel(id, baseUrl);
  }

  // Cloud provider — use pi-ai registry
  if (!modelId) {
    // Pick first model for this provider
    const models = getModels(provider as any);
    if (models.length === 0) {
      throw new Error(`No models found for provider "${provider}".`);
    }
    return models[0];
  }

  return getModel(provider as any, modelId as any);
}
