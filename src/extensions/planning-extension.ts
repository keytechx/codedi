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

const PLANNING_PROMPT = \`You are a senior software engineer. Given a coding task, create a clear, concise execution plan.

Output a brief summary followed by 3-5 numbered steps.

Format:
**Plan:** [One sentence describing the approach]
1. [Step 1 - be specific and actionable]
2. [Step 2]
3. [Step 3]

Be concise and focus on WHAT to do, not WHY. No explanations, no thinking process, no extra text.\`;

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

  // Clean up the text - remove extra whitespace and empty lines
  const lines = planText
    .split("\\n")
    .map(l => l.trim())
    .filter(l => l.length > 0);

  if (lines.length === 0) {
    return "No plan generated";
  }

  // Simple format without box - just indent the plan
  return "\\n📋 " + lines.join("\\n   ") + "\\n";
}

/**
 * Call the reasoning model directly via HTTP API.
 */
async function callReasoningModel(config, systemPrompt, userPrompt) {
  const requestBody = {
    model: config.modelId,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt }
    ],
    temperature: 0.3,
    max_tokens: 1000,
    stream: false
  };

  const response = await fetch(config.baseUrl + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(requestBody)
  });

  if (!response.ok) {
    let errorMsg = "HTTP " + response.status;
    try {
      const errorData = await response.json();
      errorMsg += ": " + (errorData.error?.message || errorData.message || JSON.stringify(errorData));
    } catch {
      errorMsg += ": " + (await response.text());
    }
    throw new Error(errorMsg);
  }

  const data = await response.json();
  let content = data.choices?.[0]?.message?.content || "";

  // Strip <think>...</think> tags if present (common in reasoning models)
  content = content.replace(/<think>[\\s\\S]*?<\\/think>/g, '').trim();

  return content;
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
      // Start spinner for thinking phase (same style as "Working...")
      ctx.ui.setWorkingMessage("Thinking...");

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
        // Restore default working message on error
        ctx.ui.setWorkingMessage();
        ctx.ui.notify("Failed to generate plan: " + (err.message || err), "error");
        planningInProgress = false;
        // Continue without plan on error
        return { action: "continue" };
      } finally {
        // Always restore default working message after planning completes
        ctx.ui.setWorkingMessage();
      }

      // Validate planText - silently proceed if empty (no warning message)
      if (!planText || typeof planText !== "string" || planText.trim().length === 0) {
        planningInProgress = false;
        return { action: "continue" };
      }

      // Log the plan to console for visibility (only if not empty)
      console.log("\\n" + formatPlanDisplay(planText) + "\\n");

      // Modify the event text directly with plan context
      // This avoids creating a new event which could cause loops
      event.text = PLAN_MARKER + "\\n\\nPLAN:\\n" + planText + "\\n\\nTASK:\\n" + originalText;

      // Reset flag before continuing
      planningInProgress = false;

      // Continue with the modified message
      return { action: "continue" };

    } catch (err) {
      // Restore default working message on error
      ctx.ui.setWorkingMessage();
      ctx.ui.notify("Planning error: " + (err.message || err), "error");
      planningInProgress = false;
      return { action: "continue" };
    }
  });
}
`;
}
