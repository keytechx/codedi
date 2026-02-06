import { homedir } from "os";
import { join } from "path";
import { mkdirSync, writeFileSync } from "fs";
import type { Model } from "@mariozechner/pi-ai";
import {
  createAgentSession as piCreateAgentSession,
  createCodingTools,
  createReadOnlyTools,
  SessionManager,
  type AgentSession,
  type CreateAgentSessionResult,
} from "@mariozechner/pi-coding-agent";

const AGENT_DIR = join(homedir(), ".rickode");

export interface CreateSessionOptions {
  model: Model<any>;
  cwd: string;
  readonly?: boolean;
  continueSession?: boolean;
}

/**
 * Write the Rickode branding extension to the agent extensions directory.
 * This extension sets the ASCII art header and registers /exit + /clear commands.
 */
function ensureBrandingExtension(): void {
  const extDir = join(AGENT_DIR, "extensions");
  mkdirSync(extDir, { recursive: true });
  writeFileSync(join(extDir, "rickode-branding.js"), EXTENSION_SOURCE);
}

export async function createSession(
  options: CreateSessionOptions
): Promise<CreateAgentSessionResult> {
  const { model, cwd, readonly: isReadonly, continueSession } = options;

  // Install the branding extension before session creation
  ensureBrandingExtension();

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
// Extension source (written to ~/.rickode/extensions/rickode-branding.js)
// ---------------------------------------------------------------------------
const EXTENSION_SOURCE = `export default function(api) {
  let sessionRef = null;

  api.on("session_start", async (_event, ctx) => {
    sessionRef = ctx.session;

    if (ctx.hasUI) {
      ctx.ui.setHeader((_tui, theme) => ({
        render(width) {
          const a = (s) => theme.bold(theme.fg("accent", s));
          const d = (s) => theme.fg("dim", s);
          return [
            "",
            a("  ██████  ██  ██████ ██   ██  ██████  ██████  ███████"),
            a("  ██   ██ ██ ██      ██  ██  ██    ██ ██   ██ ██     "),
            a("  ██████  ██ ██      █████   ██    ██ ██   ██ █████  "),
            a("  ██   ██ ██ ██      ██  ██  ██    ██ ██   ██ ██     "),
            a("  ██   ██ ██  ██████ ██   ██  ██████  ██████  ███████"),
            "",
            d("  Type a message to start. Use / for commands."),
            "",
          ];
        },
        invalidate() {}
      }));
    }
  });

  api.registerCommand("exit", {
    description: "Exit Rickode",
    handler: async () => {
      process.exit(0);
    }
  });

  api.registerCommand("clear", {
    description: "Clear conversation and start fresh",
    handler: async () => {
      if (sessionRef) {
        await sessionRef.newSession();
      }
    }
  });
}
`;
