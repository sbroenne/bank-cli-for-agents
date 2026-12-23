#!/usr/bin/env node
import { spawn } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { run, version } from "./app.ts";
import { computerChip } from "./chip.ts";
import { CliError, EXIT } from "./errors.ts";
import { defaultDataDir } from "./store.ts";

function ask(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = createInterface({ input: process.stdin, output: process.stdout });
    input.on("close", () => reject(new CliError("cancelled", EXIT.needsUser, "Cancelled.", "Run the command again when you are ready.")));
    input.question(question, (answer) => {
      resolve(answer);
      input.close();
    });
  });
}

/** Starts the browser directly, without a command shell that could misread the address. */
function openBrowser(url: string): void {
  const windows = process.platform === "win32";
  const file = windows ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "rundll32.exe") : "/usr/bin/open";
  spawn(file, windows ? ["url.dll,FileProtocolHandler", url] : [url], { stdio: "ignore", detached: true })
    .on("error", () => {})
    .unref();
}

process.exitCode = await run(process.argv.slice(2), {
  dataDir: defaultDataDir(),
  chip: computerChip,
  fetch,
  out: (text) => void process.stdout.write(text),
  err: (text) => void process.stderr.write(text),
  interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  ask,
  openBrowser,
  now: Date.now,
  // npx does not install the command, so messages must show the npx form.
  command: process.env.npm_command === "exec" ? `npx bank-cli-for-agents@${version}` : "bank-cli-for-agents",
});
