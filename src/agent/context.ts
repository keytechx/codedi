import { ChatMessage } from "../llm/lmstudio.js";
import { MiniCodeConfig } from "../config.js";

/**
 * Estimate token count for a message (rough approximation)
 * Uses ~4 characters per token as a simple heuristic
 */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Calculate total tokens used in message history
 */
export function calculateContextTokens(messages: ChatMessage[]): number {
  let total = 0;

  for (const msg of messages) {
    if (msg.content) {
      total += estimateTokens(msg.content);
    }

    if (msg.tool_calls) {
      for (const tc of msg.tool_calls) {
        total += estimateTokens(tc.function.name);
        total += estimateTokens(tc.function.arguments);
      }
    }
  }

  return total;
}

/**
 * Compact message history when approaching context window limit
 * Strategy: Keep system prompt, summarize older messages, keep recent messages
 */
export function compactContext(
  messages: ChatMessage[],
  config: MiniCodeConfig
): ChatMessage[] {
  const maxTokens = config.agent.contextWindow;
  const currentTokens = calculateContextTokens(messages);

  // If within limits, no compaction needed
  if (currentTokens < maxTokens * 0.8) {
    return messages;
  }

  // Keep system prompt (first message)
  const systemPrompt = messages[0];
  const nonSystemMessages = messages.slice(1);

  // Keep the most recent messages that fit in ~60% of context
  const targetTokens = maxTokens * 0.6;
  const recentMessages: ChatMessage[] = [];
  let recentTokens = 0;

  for (let i = nonSystemMessages.length - 1; i >= 0; i--) {
    const msg = nonSystemMessages[i];
    const msgTokens = estimateTokens(msg.content || "") +
      (msg.tool_calls?.reduce((sum, tc) =>
        sum + estimateTokens(tc.function.name + tc.function.arguments), 0) || 0);

    if (recentTokens + msgTokens > targetTokens) {
      break;
    }

    recentMessages.unshift(msg);
    recentTokens += msgTokens;
  }

  // If we had to drop messages, add a summary note
  const droppedCount = nonSystemMessages.length - recentMessages.length;

  if (droppedCount > 0) {
    const summaryMessage: ChatMessage = {
      role: "system",
      content: `[Note: ${droppedCount} earlier messages have been compacted to fit the context window. The conversation continues from the most recent exchanges.]`,
    };

    return [systemPrompt, summaryMessage, ...recentMessages];
  }

  return [systemPrompt, ...recentMessages];
}
