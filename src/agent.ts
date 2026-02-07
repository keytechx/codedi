import { homedir } from "os";
import { join } from "path";
import { mkdirSync, writeFileSync, unlinkSync, existsSync } from "fs";
import type { Model } from "@mariozechner/pi-ai";
import {
  createAgentSession as piCreateAgentSession,
  createCodingTools,
  createReadOnlyTools,
  SessionManager,
  type AgentSession,
  type CreateAgentSessionResult,
} from "@mariozechner/pi-coding-agent";
import { createPlanningExtensionSource } from "./extensions/planning-extension.js";

const AGENT_DIR = join(homedir(), ".rickode");

export interface ReasoningModelConfig {
  baseUrl: string;
  modelId: string;
}

export interface CreateSessionOptions {
  model: Model<any>;
  cwd: string;
  readonly?: boolean;
  continueSession?: boolean;
  disablePlanning?: boolean;
  reasoningModel?: ReasoningModelConfig;
}

/**
 * Write the Rickode extensions to the agent extensions directory.
 * - Branding extension: ASCII art header, /exit and /clear commands
 * - Planning extension: Automatic plan generation before task execution
 */
function ensureExtensions(
  disablePlanning: boolean,
  reasoningModel?: ReasoningModelConfig
): void {
  const extDir = join(AGENT_DIR, "extensions");
  mkdirSync(extDir, { recursive: true });
  writeFileSync(join(extDir, "rickode-branding.js"), BRANDING_EXTENSION_SOURCE);

  const planningExtPath = join(extDir, "rickode-planning.js");
  if (disablePlanning) {
    // Remove planning extension if it exists and planning is disabled
    if (existsSync(planningExtPath)) {
      unlinkSync(planningExtPath);
    }
  } else {
    const planningSource = createPlanningExtensionSource(reasoningModel);
    writeFileSync(planningExtPath, planningSource);
  }
}

export async function createSession(
  options: CreateSessionOptions
): Promise<CreateAgentSessionResult> {
  const { model, cwd, readonly: isReadonly, continueSession, disablePlanning, reasoningModel } = options;

  // Install extensions before session creation
  ensureExtensions(disablePlanning ?? false, reasoningModel);

  const sessionManager = continueSession
    ? SessionManager.continueRecent(cwd)
    : SessionManager.create(cwd);

  const tools = isReadonly
    ? createReadOnlyTools(cwd)
    : createCodingTools(cwd);

  return piCreateAgentSession({
    model,
    cwd,
    tools,
    sessionManager,
    agentDir: AGENT_DIR,
  });
}

export type { AgentSession };

// ---------------------------------------------------------------------------
// Branding extension source (written to ~/.rickode/extensions/rickode-branding.js)
// ---------------------------------------------------------------------------
const BRANDING_EXTENSION_SOURCE = `export default function(api) {
  let sessionRef = null;

  api.on("session_start", async (_event, ctx) => {
    sessionRef = ctx.session;

    if (ctx.hasUI) {
      ctx.ui.setHeader((_tui, theme) => ({
        render(width) {
          const art = {
            R: ["█████ ", "██  ██", "█████ ", "██ ██ ", "██  ██"],
            i: ["██", "  ", "██", "██", "██"],
            c: ["    ", "    ", "████", "██  ", "████"],
            K: ["██  ██", "██ ██ ", "████  ", "██ ██ ", "██  ██"],
            o: ["      ", "      ", " ████ ", "██  ██", " ████ "],
            d: ["    ██", "    ██", " █████", "██  ██", " █████"],
            e: ["     ", "     ", " ████", "█████", "████ "]
          };
          const colors = [
            "\\x1b[1;91m", "\\x1b[93m", "\\x1b[92m",
            "\\x1b[1;96m", "\\x1b[94m", "\\x1b[95m", "\\x1b[93m"
          ];
          const rs = "\\x1b[0m";
          const word = ["R", "i", "c", "K", "o", "d", "e"];
          const dim = (s) => theme.fg("dim", s);
          const lines = [];
          for (let row = 0; row < 5; row++) {
            let line = "  ";
            for (let j = 0; j < word.length; j++) {
              const seg = art[word[j]][row];
              line += seg.includes("█") ? colors[j] + seg + rs : seg;
              if (j < word.length - 1) line += "  ";
            }
            lines.push(line);
          }
          return ["", ...lines, "", dim("  Type a message to start. Use / for commands."), ""];
        },
        invalidate() {}
      }));
    }
  });

  api.registerCommand("exit", {
    description: "Exit RicKode",
    handler: async () => {
      process.exit(0);
    }
  });

  api.registerCommand("clear", {
    description: "Clear conversation and start fresh",
    handler: async (_args, ctx) => {
      await ctx.newSession();
    }
  });
}
`;
