import { MiniCodeConfig } from "../config.js";
import { LMStudioClient, ChatMessage, ToolCall, ChatCompletionChunk } from "../llm/lmstudio.js";
import { tools, executeTool, getReadOnlyTools } from "../tools/index.js";
import { buildSystemPrompt } from "./system-prompt.js";

export interface AgentEvents {
  onTextDelta?: (text: string) => void;
  onToolCallStart?: (name: string, args: Record<string, unknown>) => void;
  onToolCallEnd?: (name: string, result: string, success: boolean) => void;
  onError?: (error: string) => void;
  onComplete?: () => void;
}

export class AgentSession {
  private client: LMStudioClient;
  private config: MiniCodeConfig;
  private cwd: string;
  private messages: ChatMessage[] = [];
  private readOnly: boolean;
  private aborted: boolean = false;

  constructor(config: MiniCodeConfig, cwd: string, readOnly: boolean = false) {
    this.config = config;
    this.cwd = cwd;
    this.readOnly = readOnly;
    this.client = new LMStudioClient(config);

    // Initialize with system prompt
    this.messages.push({
      role: "system",
      content: buildSystemPrompt(cwd),
    });
  }

  async checkConnection(): Promise<{ ok: boolean; model?: string; error?: string }> {
    try {
      const healthy = await this.client.checkHealth();
      if (!healthy) {
        return {
          ok: false,
          error: "LM Studio server not running. Start it at localhost:1234",
        };
      }

      const model = await this.client.discoverModel();
      return { ok: true, model };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async prompt(message: string, events: AgentEvents): Promise<void> {
    this.aborted = false;

    // Add user message
    this.messages.push({
      role: "user",
      content: message,
    });

    await this.runAgentLoop(events);
  }

  private async runAgentLoop(events: AgentEvents): Promise<void> {
    const availableTools = this.readOnly ? getReadOnlyTools() : tools;

    while (!this.aborted) {
      // Collect streaming response
      let assistantContent = "";
      let toolCalls: ToolCall[] = [];
      const toolCallsInProgress: Map<number, { id: string; name: string; arguments: string }> =
        new Map();

      try {
        for await (const chunk of this.client.streamChat(
          this.messages,
          availableTools,
          this.config
        )) {
          if (this.aborted) break;

          const choice = chunk.choices[0];
          if (!choice) continue;

          // Handle text content
          if (choice.delta.content) {
            assistantContent += choice.delta.content;
            events.onTextDelta?.(choice.delta.content);
          }

          // Handle tool calls
          if (choice.delta.tool_calls) {
            for (const tc of choice.delta.tool_calls) {
              const existing = toolCallsInProgress.get(tc.index);

              if (existing) {
                // Append to existing tool call
                if (tc.function?.arguments) {
                  existing.arguments += tc.function.arguments;
                }
              } else {
                // New tool call
                toolCallsInProgress.set(tc.index, {
                  id: tc.id || `call_${Date.now()}_${tc.index}`,
                  name: tc.function?.name || "",
                  arguments: tc.function?.arguments || "",
                });
              }
            }
          }

          // Check for finish
          if (choice.finish_reason === "tool_calls" || choice.finish_reason === "stop") {
            break;
          }
        }
      } catch (err) {
        events.onError?.(err instanceof Error ? err.message : String(err));
        return;
      }

      // Convert tool calls map to array
      toolCalls = Array.from(toolCallsInProgress.values()).map((tc) => ({
        id: tc.id,
        type: "function" as const,
        function: {
          name: tc.name,
          arguments: tc.arguments,
        },
      }));

      // Add assistant message
      if (assistantContent || toolCalls.length > 0) {
        const assistantMessage: ChatMessage = {
          role: "assistant",
          content: assistantContent || null,
        };

        if (toolCalls.length > 0) {
          assistantMessage.tool_calls = toolCalls;
        }

        this.messages.push(assistantMessage);
      }

      // If no tool calls, we're done
      if (toolCalls.length === 0) {
        events.onComplete?.();
        return;
      }

      // Execute tool calls
      for (const toolCall of toolCalls) {
        if (this.aborted) break;

        const name = toolCall.function.name;
        let args: Record<string, unknown>;

        try {
          args = JSON.parse(toolCall.function.arguments || "{}");
        } catch {
          args = {};
        }

        events.onToolCallStart?.(name, args);

        const result = await executeTool(name, args, this.cwd, this.config);

        events.onToolCallEnd?.(name, result.output || result.error || "", result.success);

        // Add tool result message
        this.messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: result.success
            ? result.output
            : `Error: ${result.error}\n${result.output || ""}`,
        });
      }

      // Continue loop for next LLM response
    }

    events.onComplete?.();
  }

  abort(): void {
    this.aborted = true;
  }

  getMessages(): ChatMessage[] {
    return [...this.messages];
  }

  getModel(): string | null {
    return this.client.getModel();
  }

  clearHistory(): void {
    this.messages = [
      {
        role: "system",
        content: buildSystemPrompt(this.cwd),
      },
    ];
  }
}
