import { readFileSync, writeFileSync, existsSync } from "fs";
import { resolve } from "path";
import { ToolDefinition } from "../llm/lmstudio.js";
import { ToolResult } from "./index.js";
import { MiniCodeConfig } from "../config.js";
import { createTwoFilesPatch } from "diff";

export const editTool: ToolDefinition = {
  type: "function",
  function: {
    name: "edit",
    description:
      "Make surgical text edits to a file using search and replace. The search text must match exactly once in the file. Use this for precise modifications rather than rewriting entire files.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "The file path to edit (relative to working directory or absolute)",
        },
        search: {
          type: "string",
          description: "The exact text to search for (must be unique in the file)",
        },
        replace: {
          type: "string",
          description: "The text to replace the search text with",
        },
      },
      required: ["path", "search", "replace"],
    },
  },
};

export async function executeEdit(
  args: Record<string, unknown>,
  cwd: string,
  config: MiniCodeConfig
): Promise<ToolResult> {
  const path = args.path as string;
  const search = args.search as string;
  const replace = args.replace as string;

  const fullPath = resolve(cwd, path);

  if (!existsSync(fullPath)) {
    return {
      success: false,
      output: "",
      error: `File not found: ${path}`,
    };
  }

  const oldContent = readFileSync(fullPath, "utf-8");

  // Count occurrences
  const occurrences = oldContent.split(search).length - 1;

  if (occurrences === 0) {
    return {
      success: false,
      output: "",
      error: `Search text not found in file: ${path}\n\nSearched for:\n${search.slice(0, 200)}${search.length > 200 ? "..." : ""}`,
    };
  }

  if (occurrences > 1) {
    return {
      success: false,
      output: "",
      error: `Search text found ${occurrences} times in file. It must be unique. Consider including more context in the search text.`,
    };
  }

  const newContent = oldContent.replace(search, replace);

  writeFileSync(fullPath, newContent, "utf-8");

  // Generate diff
  let diffOutput = "";
  if (config.ui.showDiffs) {
    const patch = createTwoFilesPatch(path, path, oldContent, newContent, "old", "new");
    diffOutput = `\n\nDiff:\n${patch}`;
  }

  return {
    success: true,
    output: `Edited file: ${path}${diffOutput}`,
  };
}
