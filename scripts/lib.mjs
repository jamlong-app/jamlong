import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export const root = fileURLToPath(new URL("..", import.meta.url));

/** Runs a command and resolves to its exit code and output. */
export function run(command, args, { echo = true, env = {} } = {}) {
  return new Promise((resolve) => {
    // pnpm is a .cmd file on Windows, which only starts through a shell.
    const shell = process.platform === "win32" && command === "pnpm";
    const child = spawn(command, args, {
      cwd: root,
      shell,
      env: { ...process.env, ...env },
    });
    const out = [];
    const all = [];
    child.stdout.on("data", (chunk) => {
      out.push(chunk);
      all.push(chunk);
      if (echo) process.stdout.write(chunk);
    });
    child.stderr.on("data", (chunk) => {
      all.push(chunk);
      if (echo) process.stderr.write(chunk);
    });
    child.on("error", (error) =>
      resolve({ code: 1, stdout: "", output: String(error) }),
    );
    child.on("close", (code) =>
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(out).toString(),
        output: Buffer.concat(all).toString(),
      }),
    );
  });
}

/** Runs a command and throws if it fails. */
export async function must(command, args, options) {
  const result = await run(command, args, options);
  if (result.code !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed\n${result.output}`);
  }
  return result;
}

/**
 * Runs lanes at the same time, and the steps of each lane in order. Every step
 * runs even after a failure, so one run reports every problem.
 */
export async function runLanes(lanes) {
  const failed = [];
  const runLane = async (steps) => {
    for (const [name, command, args] of steps) {
      const started = performance.now();
      const { code, output } = await run(command, args, { echo: false });
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      console.log(`${code === 0 ? "ok  " : "FAIL"} ${name} (${seconds}s)`);
      if (code !== 0) {
        failed.push(name);
        console.log(output);
      }
    }
  };
  await Promise.all(lanes.map(runLane));
  if (failed.length > 0) {
    console.error(`Failed: ${failed.join(", ")}`);
    process.exitCode = 1;
  }
}
