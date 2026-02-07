import type { Model } from "@mariozechner/pi-ai";

/**
 * Create a Model object for a local OpenAI-compatible provider (LM Studio, Ollama, etc.).
 */
export function createLocalModel(
  id: string,
  baseUrl: string,
  provider: string = "lm-studio",
  contextWindow: number = 128000,
  maxTokens: number = 16384
): Model<"openai-completions"> {
  return {
    id,
    name: id,
    api: "openai-completions",
    provider,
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
 * Auto-discover the first loaded model from a local provider (LM Studio, Ollama, etc.).
 */
export async function discoverLocalModel(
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

const LOCAL_PROVIDERS: Record<string, string> = {
  "lm-studio": "http://127.0.0.1:1234/v1",
  "ollama": "http://127.0.0.1:11434/v1",
};

/**
 * Resolve a model based on provider and model ID.
 *
 * For local providers (LM Studio, Ollama): auto-discovers or uses provided model ID.
 */
export async function resolveModel(options: {
  provider: string;
  modelId?: string;
  url?: string;
}): Promise<Model<any>> {
  const { provider, modelId, url } = options;

  const defaultUrl = LOCAL_PROVIDERS[provider];
  if (defaultUrl) {
    const baseUrl = url || defaultUrl;
    let id: string | undefined = modelId;

    if (!id) {
      id = (await discoverLocalModel(baseUrl)) ?? undefined;
      if (!id) {
        const displayName = provider === "ollama" ? "Ollama" : "LM Studio";
        throw new Error(
          `No models loaded in ${displayName} at ${baseUrl}. ` +
            `Make sure ${displayName} is running with a model loaded.`
        );
      }
    }

    return createLocalModel(id, baseUrl, provider);
  }

  throw new Error(
    `Unknown provider "${provider}". Supported providers: ${Object.keys(LOCAL_PROVIDERS).join(", ")}`
  );
}
