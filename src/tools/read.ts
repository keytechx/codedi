import { readFileSync, existsSync, statSync, openSync, readSync, closeSync } from "fs";
import { resolve } from "path";
import { ToolDefinition } from "../llm/lmstudio.js";
import { ToolResult } from "./index.js";
import { MiniCodeConfig } from "../config.js";

export const readTool: ToolDefinition = {
  type: "function",
  function: {
    name: "read",
    description:
      "Read the contents of a file. Supports reading specific line ranges. Returns the file content with line numbers.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "The file path to read (relative to working directory or absolute)",
        },
        start_line: {
          type: "number",
          description: "Starting line number (1-indexed, optional)",
        },
        end_line: {
          type: "number",
          description: "Ending line number (1-indexed, inclusive, optional)",
        },
      },
      required: ["path"],
    },
  },
};

export async function executeRead(
  args: Record<string, unknown>,
  cwd: string,
  config: MiniCodeConfig
): Promise<ToolResult> {
  const path = args.path as string;
  const startLine = args.start_line as number | undefined;
  const endLine = args.end_line as number | undefined;

  const fullPath = resolve(cwd, path);

  if (!existsSync(fullPath)) {
    return {
      success: false,
      output: "",
      error: `File not found: ${path}`,
    };
  }

  const stat = statSync(fullPath);

  if (stat.isDirectory()) {
    return {
      success: false,
      output: "",
      error: `Path is a directory, not a file: ${path}`,
    };
  }

  if (stat.size > config.tools.maxFileSize) {
    return {
      success: false,
      output: "",
      error: `File too large (${stat.size} bytes). Max size: ${config.tools.maxFileSize} bytes`,
    };
  }

  // Check if file is binary
  const buffer = Buffer.alloc(8192);
  const fd = openSync(fullPath, "r");
  const bytesRead = readSync(fd, buffer, 0, 8192, 0);
  closeSync(fd);

  let isBinary = false;
  for (let i = 0; i < bytesRead; i++) {
    if (buffer[i] === 0) {
      isBinary = true;
      break;
    }
  }

  if (isBinary) {
    return {
      success: false,
      output: "",
      error: `Cannot read binary file: ${path}`,
    };
  }

  const content = readFileSync(fullPath, "utf-8");
  const lines = content.split("\n");

  let start = 1;
  let end = lines.length;

  if (startLine !== undefined) {
    start = Math.max(1, startLine);
  }

  if (endLine !== undefined) {
    end = Math.min(lines.length, endLine);
  }

  const selectedLines = lines.slice(start - 1, end);
  const numberedLines = selectedLines.map(
    (line, idx) => `${String(start + idx).padStart(4, " ")} | ${line}`
  );

  const output = numberedLines.join("\n");
  const lineInfo =
    startLine || endLine
      ? ` (lines ${start}-${end} of ${lines.length})`
      : ` (${lines.length} lines)`;

  return {
    success: true,
    output: `File: ${path}${lineInfo}\n\n${output}`,
  };
}
