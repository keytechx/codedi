import { writeFileSync, existsSync, readFileSync, mkdirSync } from "fs";
import { resolve, dirname } from "path";
import { ToolDefinition } from "../llm/lmstudio.js";
import { ToolResult } from "./index.js";
import { MiniCodeConfig } from "../config.js";
import { createTwoFilesPatch } from "diff";

export const writeTool: ToolDefinition = {
  type: "function",
  function: {
    name: "write",
    description:
      "Write content to a file. Creates the file if it doesn't exist, or overwrites if it does. Creates parent directories as needed.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "The file path to write to (relative to working directory or absolute)",
        },
        content: {
          type: "string",
          description: "The content to write to the file",
        },
      },
      required: ["path", "content"],
    },
  },
};

export async function executeWrite(
  args: Record<string, unknown>,
  cwd: string,
  config: MiniCodeConfig
): Promise<ToolResult> {
  const path = args.path as string;
  const content = args.content as string;

  const fullPath = resolve(cwd, path);
  const dir = dirname(fullPath);

  // Create parent directories if needed
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }

  let oldContent = "";
  const fileExists = existsSync(fullPath);

  if (fileExists) {
    oldContent = readFileSync(fullPath, "utf-8");
  }

  writeFileSync(fullPath, content, "utf-8");

  // Generate diff if file existed
  let diffOutput = "";
  if (fileExists && config.ui.showDiffs) {
    const patch = createTwoFilesPatch(path, path, oldContent, content, "old", "new");
    diffOutput = `\n\nDiff:\n${patch}`;
  }

  const action = fileExists ? "Updated" : "Created";
  const lines = content.split("\n").length;

  return {
    success: true,
    output: `${action} file: ${path} (${lines} lines)${diffOutput}`,
  };
}
