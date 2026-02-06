import { existsSync, readFileSync, writeFileSync, readdirSync, mkdirSync, unlinkSync } from "fs";
import { join } from "path";
import { ChatMessage } from "../llm/lmstudio.js";
import { MiniCodeConfig } from "../config.js";

export interface SavedSession {
  id: string;
  createdAt: string;
  updatedAt: string;
  cwd: string;
  model: string | null;
  messages: ChatMessage[];
}

function generateSessionId(): string {
  const now = new Date();
  return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}_${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;
}

export function saveSession(
  messages: ChatMessage[],
  cwd: string,
  model: string | null,
  config: MiniCodeConfig,
  existingId?: string
): string {
  if (!existsSync(config.session.directory)) {
    mkdirSync(config.session.directory, { recursive: true });
  }

  const id = existingId || generateSessionId();
  const now = new Date().toISOString();

  const session: SavedSession = {
    id,
    createdAt: existingId ? loadSession(id, config)?.createdAt || now : now,
    updatedAt: now,
    cwd,
    model,
    messages,
  };

  const filePath = join(config.session.directory, `${id}.json`);
  writeFileSync(filePath, JSON.stringify(session, null, 2));

  return id;
}

export function loadSession(id: string, config: MiniCodeConfig): SavedSession | null {
  const filePath = join(config.session.directory, `${id}.json`);

  if (!existsSync(filePath)) {
    return null;
  }

  try {
    const data = readFileSync(filePath, "utf-8");
    return JSON.parse(data) as SavedSession;
  } catch {
    return null;
  }
}

export function listSessions(config: MiniCodeConfig): SavedSession[] {
  if (!existsSync(config.session.directory)) {
    return [];
  }

  const files = readdirSync(config.session.directory).filter((f) => f.endsWith(".json"));
  const sessions: SavedSession[] = [];

  for (const file of files) {
    try {
      const data = readFileSync(join(config.session.directory, file), "utf-8");
      sessions.push(JSON.parse(data) as SavedSession);
    } catch {
      // Skip invalid files
    }
  }

  // Sort by updatedAt, most recent first
  sessions.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  return sessions;
}

export function getLatestSession(config: MiniCodeConfig): SavedSession | null {
  const sessions = listSessions(config);
  return sessions.length > 0 ? sessions[0] : null;
}

export function deleteSession(id: string, config: MiniCodeConfig): boolean {
  const filePath = join(config.session.directory, `${id}.json`);

  if (!existsSync(filePath)) {
    return false;
  }

  try {
    unlinkSync(filePath);
    return true;
  } catch {
    return false;
  }
}
