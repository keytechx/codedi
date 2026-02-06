import { ToolDefinition } from "../llm/lmstudio.js";
import { readTool, executeRead } from "./read.js";
import { writeTool, executeWrite } from "./write.js";
import { editTool, executeEdit } from "./edit.js";
import { bashTool, executeBash } from "./bash.js";
import { grepTool, executeGrep } from "./grep.js";
import { findTool, executeFind } from "./find.js";
import { MiniCodeConfig } from "../config.js";

export interface ToolResult {
  success: boolean;
  output: string;
  error?: string;
}

export type ToolExecutor = (
  args: Record<string, unknown>,
  cwd: string,
  config: MiniCodeConfig
) => Promise<ToolResult>;

export const tools: ToolDefinition[] = [
  readTool,
  writeTool,
  editTool,
  bashTool,
  grepTool,
  findTool,
];

const executors: Record<string, ToolExecutor> = {
  read: executeRead,
  write: executeWrite,
  edit: executeEdit,
  bash: executeBash,
  grep: executeGrep,
  find: executeFind,
};

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  cwd: string,
  config: MiniCodeConfig
): Promise<ToolResult> {
  const executor = executors[name];

  if (!executor) {
    return {
      success: false,
      output: "",
      error: `Unknown tool: ${name}`,
    };
  }

  try {
    return await executor(args, cwd, config);
  } catch (err) {
    return {
      success: false,
      output: "",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function getReadOnlyTools(): ToolDefinition[] {
  return [readTool, grepTool, findTool];
}
