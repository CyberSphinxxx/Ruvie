import { spawn } from "node:child_process";
import { readSecret } from "./read-secret.mjs";
import { prepareCatalog } from "./prepare-catalog-preview.mjs";
const token = await readSecret();
await prepareCatalog(token);
await new Promise((resolve, reject) => {
  const child = spawn(
    process.execPath,
    [
      "scripts/run-with-rust.mjs",
      "cargo",
      "run",
      "-p",
      "ruvie-core",
      "--example",
      "configure_tmdb",
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
  child.stdin.end(`${token}\n`);
  child.on("error", reject);
  child.on("exit", (code) =>
    code === 0
      ? resolve()
      : reject(new Error("Could not configure the native credential vault.")),
  );
});
