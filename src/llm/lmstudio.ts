import { MiniCodeConfig } from "../config.js";

export interface LMStudioModel {
  id: string;
  object: string;
  owned_by: string;
}

export interface ModelsResponse {
  data: LMStudioModel[];
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface ToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: "object";
      properties: Record<string, unknown>;
      required?: string[];
    };
  };
}

export interface ChatCompletionRequest {
  model: string;
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  tool_choice?: "auto" | "none" | { type: "function"; function: { name: string } };
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
}

export interface ChatCompletionChunk {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: {
    index: number;
    delta: {
      role?: string;
      content?: string | null;
      tool_calls?: {
        index: number;
        id?: string;
        type?: string;
        function?: {
          name?: string;
          arguments?: string;
        };
      }[];
    };
    finish_reason: string | null;
  }[];
}

export class LMStudioClient {
  private baseUrl: string;
  private apiKey: string;
  private model: string | null;

  constructor(config: MiniCodeConfig) {
    this.baseUrl = config.lmstudio.baseUrl;
    this.apiKey = config.lmstudio.apiKey;
    this.model = config.lmstudio.model;
  }

  async discoverModel(): Promise<string> {
    if (this.model) {
      return this.model;
    }

    const response = await fetch(`${this.baseUrl}/models`, {
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch models: ${response.statusText}`);
    }

    const data = (await response.json()) as ModelsResponse;

    if (!data.data || data.data.length === 0) {
      throw new Error("No models loaded in LM Studio. Please load a model first.");
    }

    this.model = data.data[0].id;
    return this.model;
  }

  async checkHealth(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/models`, {
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
        },
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  async *streamChat(
    messages: ChatMessage[],
    tools: ToolDefinition[],
    config: MiniCodeConfig
  ): AsyncGenerator<ChatCompletionChunk> {
    const model = await this.discoverModel();

    const requestBody: ChatCompletionRequest = {
      model,
      messages,
      tools: tools.length > 0 ? tools : undefined,
      tool_choice: tools.length > 0 ? "auto" : undefined,
      temperature: config.agent.temperature,
      max_tokens: config.agent.maxTokens,
      stream: true,
    };

    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Chat completion failed: ${error}`);
    }

    if (!response.body) {
      throw new Error("No response body");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed === "data: [DONE]") continue;
        if (!trimmed.startsWith("data: ")) continue;

        try {
          const json = JSON.parse(trimmed.slice(6)) as ChatCompletionChunk;
          yield json;
        } catch {
          // Skip invalid JSON
        }
      }
    }
  }

  getModel(): string | null {
    return this.model;
  }
}
