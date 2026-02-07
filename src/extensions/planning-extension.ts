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

// Use a unique marker that won't appear in normal text
const PLAN_MARKER = "[[RICKODE_PLAN]]";

function shouldSkipPlanning(text) {
  const trimmed = text.trim().toLowerCase();

  // Skip empty or very short inputs
  if (!trimmed || trimmed.length < 5) return true;

  // Skip commands (start with /)
  if (trimmed.startsWith("/")) return true;

  // Skip if already has plan marker
  if (text.includes(PLAN_MARKER)) return true;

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
  if (!planText || typeof planText !== "string") {
    return "No plan generated";
  }
  const lines = planText.split("\\n").filter(l => l.trim());
  if (lines.length === 0) {
    return "No plan generated";
  }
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

/**
 * Extract text content from various response formats
 */
function extractContent(response) {
  if (!response) return "";
  if (typeof response === "string") return response;
  if (typeof response.content === "string") return response.content;
  if (response.choices?.[0]?.message?.content) return response.choices[0].message.content;
  if (response.choices?.[0]?.text) return response.choices[0].text;
  if (response.message?.content) return response.message.content;
  if (response.text) return response.text;
  return String(response);
}

export default function(api) {
  // Track planning state to prevent recursion
  let planningInProgress = false;

  api.on("input", async (event, ctx) => {
    // Skip if no UI (print mode, RPC mode)
    if (!ctx.hasUI) {
      return { action: "continue" };
    }

    // Skip if planning is already in progress (prevent recursion)
    if (planningInProgress) {
      return { action: "continue" };
    }

    // Skip for simple queries or already planned messages
    if (shouldSkipPlanning(event.text)) {
      return { action: "continue" };
    }

    // Set flag BEFORE any async operations
    planningInProgress = true;
    const originalText = event.text;

    try {
      // Show planning status
      ctx.ui.notify("Generating plan...", "info");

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
          planText = extractContent(response);
        }
      } catch (err) {
        ctx.ui.notify("Failed to generate plan: " + (err.message || err), "error");
        planningInProgress = false;
        // Continue without plan on error
        return { action: "continue" };
      }

      // Validate planText
      if (!planText || typeof planText !== "string" || planText.trim().length === 0) {
        ctx.ui.notify("Empty plan response, proceeding without plan", "warning");
        planningInProgress = false;
        return { action: "continue" };
      }

      // Log the plan to console for visibility
      console.log("\\n" + formatPlanDisplay(planText) + "\\n");

      // Modify the event text directly with plan context
      // This avoids creating a new event which could cause loops
      event.text = PLAN_MARKER + "\\n\\nPLAN:\\n" + planText + "\\n\\nTASK:\\n" + originalText;

      // Reset flag before continuing
      planningInProgress = false;

      // Continue with the modified message
      return { action: "continue" };

    } catch (err) {
      ctx.ui.notify("Planning error: " + (err.message || err), "error");
      planningInProgress = false;
      return { action: "continue" };
    }
  });
}
`;
}
