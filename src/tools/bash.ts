import { spawn } from "child_process";
import { ToolDefinition } from "../llm/lmstudio.js";
import { ToolResult } from "./index.js";
import { MiniCodeConfig } from "../config.js";

export const bashTool: ToolDefinition = {
  type: "function",
  function: {
    name: "bash",
    description:
      "Execute a shell command in the working directory. Returns stdout and stderr. Use for running builds, tests, git commands, etc.",
    parameters: {
      type: "object",
      properties: {
        command: {
          type: "string",
          description: "The shell command to execute",
        },
      },
      required: ["command"],
    },
  },
};

export async function executeBash(
  args: Record<string, unknown>,
  cwd: string,
  config: MiniCodeConfig
): Promise<ToolResult> {
  const command = args.command as string;

  // Check allowed commands if restricted
  if (config.tools.allowedCommands) {
    const firstWord = command.split(/\s+/)[0];
    if (!config.tools.allowedCommands.includes(firstWord)) {
      return {
        success: false,
        output: "",
        error: `Command '${firstWord}' is not in the allowed commands list`,
      };
    }
  }

  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let killed = false;

    const proc = spawn("bash", ["-c", command], {
      cwd,
      env: { ...process.env },
      stdio: ["ignore", "pipe", "pipe"],
    });

    const timeout = setTimeout(() => {
      killed = true;
      proc.kill("SIGTERM");
      setTimeout(() => proc.kill("SIGKILL"), 1000);
    }, config.tools.bashTimeout);

    proc.stdout.on("data", (data) => {
      stdout += data.toString();
      // Truncate if too long
      if (stdout.length > 50000) {
        stdout = stdout.slice(0, 50000) + "\n... (output truncated)";
        proc.kill("SIGTERM");
      }
    });

    proc.stderr.on("data", (data) => {
      stderr += data.toString();
      if (stderr.length > 50000) {
        stderr = stderr.slice(0, 50000) + "\n... (output truncated)";
      }
    });

    proc.on("close", (code) => {
      clearTimeout(timeout);

      let output = "";
      if (stdout) output += stdout;
      if (stderr) output += (output ? "\n\nstderr:\n" : "") + stderr;

      if (killed) {
        resolve({
          success: false,
          output,
          error: `Command timed out after ${config.tools.bashTimeout}ms`,
        });
      } else if (code !== 0) {
        resolve({
          success: false,
          output,
          error: `Command exited with code ${code}`,
        });
      } else {
        resolve({
          success: true,
          output: output || "(no output)",
        });
      }
    });

    proc.on("error", (err) => {
      clearTimeout(timeout);
      resolve({
        success: false,
        output: "",
        error: `Failed to execute command: ${err.message}`,
      });
    });
  });
}
