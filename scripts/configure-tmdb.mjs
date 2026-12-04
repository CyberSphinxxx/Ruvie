import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readSecret } from "./read-secret.mjs";
import { prepareCatalog } from "./prepare-catalog-preview.mjs";

const runWithRustPath = fileURLToPath(new URL("./run-with-rust.mjs", import.meta.url));
const rootDir = fileURLToPath(new URL("..", import.meta.url));

const token = await readSecret();
await prepareCatalog(token);
await new Promise((resolve, reject) => {
  const child = spawn(
    process.execPath,
    [
      runWithRustPath,
      "cargo",
      "run",
      "-p",
      "ruvie-core",
      "--example",
      "configure_tmdb",
    ],
    { cwd: rootDir, stdio: ["pipe", "inherit", "inherit"] },
  );
  child.stdin.on("error", () => {});
  child.stdin.end(`${token}\n`);
  child.on("error", reject);
  child.on("exit", (code) =>
    code === 0
      ? resolve()
      : reject(new Error("Could not configure the native credential vault.")),
  );
});
