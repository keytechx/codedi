/**
 * Planning Extension for Rickode
 *
 * Automatically generates an execution plan for non-trivial tasks
 * before proceeding. Plans are executed automatically without user approval.
 * Supports using a separate reasoning model for plan generation.
 */

export interface ReasoningModelConfig {
  baseUrl: string;
  modelId: string;
}

/**
 * Creates the planning extension source with optional reasoning model config.
 * If reasoningModel is provided, the extension will use direct API calls to that model.
 * Otherwise, it falls back to using ctx.model (the main coding model).
 */
export function createPlanningExtensionSource(
  reasoningModel?: ReasoningModelConfig
): string {
  const reasoningConfig = reasoningModel
    ? `const REASONING_MODEL = ${JSON.stringify(reasoningModel)};`
    : `const REASONING_MODEL = null;`;

  return `
${reasoningConfig}

const PLANNING_PROMPT = \`You are a planning assistant for a coding agent. Given a coding task, create a clear, actionable plan.

For each step provide:
1. A brief action (what to do)
2. Reasoning (why this step is needed)

IMPORTANT: Respond ONLY with numbered steps in this exact format:
1. [Action]
   → [Reasoning]

2. [Action]
   → [Reasoning]

Keep to 3-7 steps. Be concise. Do not include any other text before or after the steps.\`;

function shouldSkipPlanning(text) {
  const trimmed = text.trim().toLowerCase();

  // Skip empty or very short inputs
  if (!trimmed || trimmed.length < 5) return true;

  // Skip commands (start with /)
  if (trimmed.startsWith("/")) return true;

  // Count words
  const words = trimmed.split(/\\s+/);
  if (words.length < 3) return true;

  // Skip greetings
  const greetings = ["hi", "hello", "hey", "thanks", "thank you", "bye", "goodbye"];
  if (greetings.some(g => trimmed === g || trimmed.startsWith(g + " ") || trimmed.startsWith(g + ","))) {
    return true;
  }

  // Skip simple questions (unless they're task-like)
  const questionStarters = ["what is", "what's", "who is", "who's", "where is", "where's",
                            "when is", "when's", "why is", "why's", "how does", "how is",
                            "is there", "are there", "can you tell", "could you tell",
                            "do you know", "does this"];
  if (questionStarters.some(q => trimmed.startsWith(q))) {
    return true;
  }

  // Skip help/info requests
  const infoPatterns = ["explain", "describe", "show me", "list", "what are", "tell me about"];
  if (words.length < 8 && infoPatterns.some(p => trimmed.startsWith(p))) {
    return true;
  }

  return false;
}

function formatPlanDisplay(planText) {
  const lines = planText.split("\\n").filter(l => l.trim());
  const boxWidth = Math.min(70, Math.max(...lines.map(l => l.length)) + 4);

  const top = "┌─ PLAN " + "─".repeat(Math.max(0, boxWidth - 9)) + "┐";
  const bottom = "└" + "─".repeat(Math.max(0, boxWidth - 2)) + "┘";

  const contentLines = lines.map(line => {
    const padded = line.substring(0, boxWidth - 4).padEnd(boxWidth - 4);
    return "│ " + padded + " │";
  });

  return [top, ...contentLines, bottom].join("\\n");
}

/**
 * Call the reasoning model directly via HTTP API.
 */
async function callReasoningModel(config, systemPrompt, userPrompt) {
  const response = await fetch(config.baseUrl + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: config.modelId,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      temperature: 0.3,
      max_tokens: 1000,
      stream: false
    })
  });

  if (!response.ok) {
    throw new Error("Reasoning model API error: " + response.status);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content || "";
}

export default function(api) {
  let isPlanning = false;

  api.on("input", async (event, ctx) => {
    // Skip if no UI (print mode, RPC mode)
    if (!ctx.hasUI) {
      return { action: "continue" };
    }

    // Skip if already in planning mode (prevent recursion)
    if (isPlanning) {
      return { action: "continue" };
    }

    // Skip for simple queries
    if (shouldSkipPlanning(event.text)) {
      return { action: "continue" };
    }

    // Skip if message already has plan context (approved plan being executed)
    if (event.text.includes("[PLAN]")) {
      return { action: "continue" };
    }

    isPlanning = true;
    const originalText = event.text;

    try {
      // Show planning status
      ctx.ui.setWidget("plan-status", {
        render: (width, theme) => theme.fg("dim", "  ⏳ Generating plan..."),
        invalidate: () => {}
      });

      let planText;
      try {
        if (REASONING_MODEL) {
          // Use separate reasoning model via direct API call
          planText = await callReasoningModel(
            REASONING_MODEL,
            PLANNING_PROMPT,
            "Task: " + originalText
          );
        } else {
          // Use main model via ctx.model
          const response = await ctx.model.chat({
            messages: [
              { role: "system", content: PLANNING_PROMPT },
              { role: "user", content: "Task: " + originalText }
            ],
            temperature: 0.3,
            maxTokens: 1000
          });
          planText = response.content;
        }
      } catch (err) {
        ctx.ui.setWidget("plan-status", undefined);
        ctx.ui.notify("Failed to generate plan: " + err.message, "error");
        isPlanning = false;
        // Continue without plan on error
        return { action: "continue" };
      }

      // Clear status widget
      ctx.ui.setWidget("plan-status", undefined);

      // Show the generated plan briefly
      ctx.ui.setWidget("plan", {
        render: (width, theme) => {
          return formatPlanDisplay(planText);
        },
        invalidate: () => {}
      });

      // Auto-execute: send message with plan context immediately
      isPlanning = false;

      const messageWithPlan = \`[PLAN]
\${planText}

[TASK]
\${originalText}\`;

      // Clear plan widget after a brief moment (will be replaced by agent output)
      setTimeout(() => {
        ctx.ui.setWidget("plan", undefined);
      }, 100);

      api.sendUserMessage(messageWithPlan);
      return { action: "handled" };

    } catch (err) {
      ctx.ui.setWidget("plan-status", undefined);
      ctx.ui.setWidget("plan", undefined);
      ctx.ui.notify("Planning error: " + err.message, "error");
      isPlanning = false;
      return { action: "continue" };
    }
  });
}
`;
}
