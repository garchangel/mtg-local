// Advisor backend that runs the local Claude Code CLI in print mode, so calls
// use the signed-in Claude subscription. Slower per call (process start), and
// counts against Claude Code usage limits. Personal local use only.
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import {
  SYSTEM_PROMPT,
  decisionSchema,
  isValidDecision,
  userPrompt,
  type Decision,
  type DecisionRequest,
  type LlmAdvisor,
} from "./advisor.ts";

interface CliResult {
  is_error?: boolean;
  subtype?: string;
  structured_output?: unknown;
  result?: string;
}

export function createCliAdvisor(model = "haiku", bin = "claude"): LlmAdvisor {
  return {
    name: `claude-cli:${model}`,
    decide(req, signal) {
      const args = [
        "-p",
        "--model", model,
        "--output-format", "json",
        "--tools", "",
        "--no-session-persistence",
        "--system-prompt", SYSTEM_PROMPT,
        "--json-schema", JSON.stringify(decisionSchema(req.options.map((o) => o.id))),
      ];
      // Run outside the project so no CLAUDE.md or project settings load.
      const child = spawn(bin, args, { cwd: tmpdir(), signal, stdio: ["pipe", "pipe", "pipe"] });
      child.stdin.end(userPrompt(req));

      return new Promise<Decision>((resolve, reject) => {
        let out = "";
        let err = "";
        child.stdout.on("data", (b: Buffer) => (out += b.toString()));
        child.stderr.on("data", (b: Buffer) => (err += b.toString()));
        child.on("error", reject);
        child.on("close", (code) => {
          if (code !== 0) return reject(new Error(`claude exited ${code}: ${err.slice(0, 300)}`));
          let parsed: CliResult;
          try {
            parsed = JSON.parse(out) as CliResult;
          } catch {
            return reject(new Error(`claude returned non-JSON: ${out.slice(0, 200)}`));
          }
          if (parsed.is_error) return reject(new Error(`claude error: ${parsed.subtype ?? "unknown"}`));
          const d = parsed.structured_output;
          if (!isValidDecision(d, req)) return reject(new Error("claude returned an invalid decision"));
          resolve(d);
        });
      });
    },
  };
}
