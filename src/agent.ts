import type { Model } from "@mariozechner/pi-ai";
import {
  createAgentSession as piCreateAgentSession,
  createCodingTools,
  createReadOnlyTools,
  SessionManager,
  type AgentSession,
  type CreateAgentSessionResult,
} from "@mariozechner/pi-coding-agent";

export interface CreateSessionOptions {
  model: Model<any>;
  cwd: string;
  readonly?: boolean;
  continueSession?: boolean;
}

export async function createSession(
  options: CreateSessionOptions
): Promise<CreateAgentSessionResult> {
  const { model, cwd, readonly: isReadonly, continueSession } = options;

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
  });
}

export type { AgentSession };
