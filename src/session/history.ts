import { ChatMessage } from "../llm/lmstudio.js";

export interface HistoryEntry {
  role: "user" | "assistant" | "tool";
  content: string;
  timestamp: Date;
  toolName?: string;
  toolSuccess?: boolean;
}

/**
 * Convert internal messages to displayable history entries
 */
export function messagesToHistory(messages: ChatMessage[]): HistoryEntry[] {
  const entries: HistoryEntry[] = [];

  for (const msg of messages) {
    // Skip system messages
    if (msg.role === "system") continue;

    if (msg.role === "user") {
      entries.push({
        role: "user",
        content: msg.content || "",
        timestamp: new Date(),
      });
    } else if (msg.role === "assistant") {
      if (msg.content) {
        entries.push({
          role: "assistant",
          content: msg.content,
          timestamp: new Date(),
        });
      }

      // Tool calls are separate entries
      if (msg.tool_calls) {
        for (const tc of msg.tool_calls) {
          entries.push({
            role: "tool",
            content: `${tc.function.name}(${tc.function.arguments})`,
            timestamp: new Date(),
            toolName: tc.function.name,
          });
        }
      }
    } else if (msg.role === "tool") {
      // Tool results - find matching tool call entry and update it
      const lastToolEntry = [...entries].reverse().find(
        (e) => e.role === "tool" && !("toolSuccess" in e)
      );

      if (lastToolEntry) {
        lastToolEntry.toolSuccess = !msg.content?.startsWith("Error:");
      }
    }
  }

  return entries;
}

/**
 * Format history for display in TUI
 */
export function formatHistory(entries: HistoryEntry[]): string {
  const lines: string[] = [];

  for (const entry of entries) {
    if (entry.role === "user") {
      lines.push(`You: ${entry.content}`);
    } else if (entry.role === "assistant") {
      lines.push(`mini-code: ${entry.content}`);
    } else if (entry.role === "tool") {
      const status = entry.toolSuccess === true ? "✓" : entry.toolSuccess === false ? "✗" : "●";
      lines.push(`  ${status} ${entry.toolName}: ${entry.content.slice(0, 100)}...`);
    }

    lines.push("");
  }

  return lines.join("\n");
}

/**
 * Get summary of conversation for display
 */
export function getConversationSummary(messages: ChatMessage[]): {
  userMessages: number;
  assistantMessages: number;
  toolCalls: number;
} {
  let userMessages = 0;
  let assistantMessages = 0;
  let toolCalls = 0;

  for (const msg of messages) {
    if (msg.role === "user") userMessages++;
    if (msg.role === "assistant") {
      assistantMessages++;
      if (msg.tool_calls) toolCalls += msg.tool_calls.length;
    }
  }

  return { userMessages, assistantMessages, toolCalls };
}
