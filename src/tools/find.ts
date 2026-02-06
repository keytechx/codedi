import { readdirSync, statSync } from "fs";
import { join, resolve, relative } from "path";
import { ToolDefinition } from "../llm/lmstudio.js";
import { ToolResult } from "./index.js";
import { MiniCodeConfig } from "../config.js";
import { existsSync } from "fs";

export const findTool: ToolDefinition = {
  type: "function",
  function: {
    name: "find",
    description:
      "List files and directories. Useful for exploring project structure. Respects common ignore patterns (.git, node_modules, etc.)",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Directory to list (default: current directory)",
        },
        pattern: {
          type: "string",
          description: "Glob pattern to filter files (e.g., '*.ts', '*.md')",
        },
        max_depth: {
          type: "number",
          description: "Maximum directory depth to traverse (default: 3)",
        },
        max_results: {
          type: "number",
          description: "Maximum number of results (default: 100)",
        },
      },
    },
  },
};

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "__pycache__",
  ".cache",
  "coverage",
  ".nyc_output",
  ".turbo",
  ".venv",
  "venv",
  ".idea",
  ".vscode",
]);

function matchGlob(name: string, pattern: string): boolean {
  // Simple glob matching
  const regex = pattern
    .replace(/\./g, "\\.")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp(`^${regex}$`).test(name);
}

function findFiles(
  dir: string,
  baseDir: string,
  pattern: string | undefined,
  maxDepth: number,
  currentDepth: number,
  results: string[],
  maxResults: number
): void {
  if (currentDepth > maxDepth || results.length >= maxResults) {
    return;
  }

  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }

  for (const entry of entries) {
    if (results.length >= maxResults) break;

    if (IGNORED_DIRS.has(entry)) continue;
    if (entry.startsWith(".") && entry !== ".") continue;

    const fullPath = join(dir, entry);
    const relativePath = relative(baseDir, fullPath);

    let stat;
    try {
      stat = statSync(fullPath);
    } catch {
      continue;
    }

    if (stat.isDirectory()) {
      results.push(`${relativePath}/`);
      findFiles(
        fullPath,
        baseDir,
        pattern,
        maxDepth,
        currentDepth + 1,
        results,
        maxResults
      );
    } else if (stat.isFile()) {
      if (!pattern || matchGlob(entry, pattern)) {
        results.push(relativePath);
      }
    }
  }
}

export async function executeFind(
  args: Record<string, unknown>,
  cwd: string,
  _config: MiniCodeConfig
): Promise<ToolResult> {
  const searchPath = (args.path as string) || ".";
  const pattern = args.pattern as string | undefined;
  const maxDepth = (args.max_depth as number) ?? 3;
  const maxResults = (args.max_results as number) ?? 100;

  const fullPath = resolve(cwd, searchPath);

  if (!existsSync(fullPath)) {
    return {
      success: false,
      output: "",
      error: `Directory not found: ${searchPath}`,
    };
  }

  const stat = statSync(fullPath);
  if (!stat.isDirectory()) {
    return {
      success: false,
      output: "",
      error: `Not a directory: ${searchPath}`,
    };
  }

  const results: string[] = [];
  findFiles(fullPath, fullPath, pattern, maxDepth, 0, results, maxResults);

  if (results.length === 0) {
    return {
      success: true,
      output: pattern
        ? `No files matching '${pattern}' found in ${searchPath}`
        : `No files found in ${searchPath}`,
    };
  }

  const truncated = results.length >= maxResults ? ` (limited to ${maxResults})` : "";

  // Sort: directories first, then files
  results.sort((a, b) => {
    const aIsDir = a.endsWith("/");
    const bIsDir = b.endsWith("/");
    if (aIsDir && !bIsDir) return -1;
    if (!aIsDir && bIsDir) return 1;
    return a.localeCompare(b);
  });

  return {
    success: true,
    output: `Found ${results.length} items${truncated} in ${searchPath}:\n\n${results.join("\n")}`,
  };
}
