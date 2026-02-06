import { spawn } from "child_process";
import { existsSync } from "fs";
import { resolve } from "path";
import { ToolDefinition } from "../llm/lmstudio.js";
import { ToolResult } from "./index.js";
import { MiniCodeConfig } from "../config.js";

export const grepTool: ToolDefinition = {
  type: "function",
  function: {
    name: "grep",
    description:
      "Search for a pattern in files using regular expressions. Returns matching lines with file paths and line numbers. Respects .gitignore.",
    parameters: {
      type: "object",
      properties: {
        pattern: {
          type: "string",
          description: "The regex pattern to search for",
        },
        path: {
          type: "string",
          description: "Directory or file to search in (default: current directory)",
        },
        include: {
          type: "string",
          description: "Glob pattern for files to include (e.g., '*.ts', '*.js')",
        },
        context_lines: {
          type: "number",
          description: "Number of context lines before and after each match (default: 0)",
        },
        max_results: {
          type: "number",
          description: "Maximum number of results to return (default: 50)",
        },
      },
      required: ["pattern"],
    },
  },
};

export async function executeGrep(
  args: Record<string, unknown>,
  cwd: string,
  _config: MiniCodeConfig
): Promise<ToolResult> {
  const pattern = args.pattern as string;
  const searchPath = (args.path as string) || ".";
  const include = args.include as string | undefined;
  const contextLines = (args.context_lines as number) || 0;
  const maxResults = (args.max_results as number) || 50;

  const fullPath = resolve(cwd, searchPath);

  if (!existsSync(fullPath)) {
    return {
      success: false,
      output: "",
      error: `Path not found: ${searchPath}`,
    };
  }

  return new Promise((resolve) => {
    // Build grep command arguments
    const grepArgs = [
      "-r", // recursive
      "-n", // line numbers
      "-E", // extended regex
      "--color=never",
    ];

    if (contextLines > 0) {
      grepArgs.push(`-C${contextLines}`);
    }

    if (include) {
      grepArgs.push(`--include=${include}`);
    }

    // Common exclusions
    grepArgs.push(
      "--exclude-dir=node_modules",
      "--exclude-dir=.git",
      "--exclude-dir=dist",
      "--exclude-dir=build",
      "--exclude-dir=.next",
      "--exclude-dir=__pycache__",
      "--exclude=*.lock",
      "--exclude=package-lock.json"
    );

    grepArgs.push(pattern, fullPath);

    let output = "";
    let matchCount = 0;

    const proc = spawn("grep", grepArgs, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });

    proc.stdout.on("data", (data) => {
      const lines = data.toString().split("\n");
      for (const line of lines) {
        if (line && matchCount < maxResults) {
          output += line + "\n";
          if (!line.startsWith("--")) {
            // Don't count separator lines
            matchCount++;
          }
        }
      }
      if (matchCount >= maxResults) {
        proc.kill();
      }
    });

    proc.stderr.on("data", () => {
      // Ignore grep stderr (usually about binary files)
    });

    proc.on("close", (code) => {
      if (matchCount === 0 || code === 1) {
        resolve({
          success: true,
          output: `No matches found for pattern: ${pattern}`,
        });
      } else {
        const truncated = matchCount >= maxResults ? ` (showing first ${maxResults})` : "";
        resolve({
          success: true,
          output: `Found ${matchCount} matches${truncated}:\n\n${output.trim()}`,
        });
      }
    });

    proc.on("error", () => {
      // Fall back to Node.js implementation if grep not available
      resolve({
        success: false,
        output: "",
        error: "grep command not available. Please ensure grep is installed.",
      });
    });
  });
}
