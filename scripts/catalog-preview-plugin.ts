import fs from "node:fs/promises";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import path from "node:path";
import type { Plugin } from "vite";

/** Expose only the sanitized metadata cache, only in the loopback dev server. */
export function catalogPreviewPlugin(): Plugin {
  return {
    name: "ruvie-local-catalog-preview",
    apply: "serve",
    configureServer(server) {
      let child: ChildProcessWithoutNullStreams | undefined;
      let sequence = 0;
      const pending = new Map<
        number,
        { resolve: (v: unknown) => void; reject: () => void }
      >();
      let starting: Promise<ChildProcessWithoutNullStreams> | undefined;
      let builder: ChildProcessWithoutNullStreams | undefined;
      let closing = false;
      async function start(): Promise<ChildProcessWithoutNullStreams> {
        if (child) return child;
        starting ??= (async () => {
          await new Promise<void>((resolve, reject) => {
            builder = spawn(
              process.execPath,
              [
                "scripts/run-with-rust.mjs",
                "cargo",
                "build",
                "--quiet",
                "-p",
                "ruvie-core",
                "--example",
                "catalog_bridge",
              ],
              { cwd: server.config.root, windowsHide: true, stdio: "pipe" },
            );
            builder.stdout.resume();
            builder.stderr.resume();
            builder.on("error", reject);
            builder.on("exit", (code) =>
              code === 0 ? resolve() : reject(new Error("Bridge build failed")),
            );
          });
          builder = undefined;
          if (closing) throw new Error("Preview closed");
          const executable = path.resolve(
            server.config.root,
            "target/debug/examples",
            process.platform === "win32"
              ? "catalog_bridge.exe"
              : "catalog_bridge",
          );
          const processHandle = spawn(
            executable,
            [path.resolve(server.config.root, ".toolchains/web-catalog-data")],
            { cwd: server.config.root, windowsHide: true, stdio: "pipe" },
          );
          child = processHandle;
          createInterface({ input: processHandle.stdout }).on(
            "line",
            (line) => {
              try {
                const value = JSON.parse(line);
                pending.get(value.id)?.resolve(value);
                pending.delete(value.id);
              } catch {
                /* Ignore non-protocol output. */
              }
            },
          );
          processHandle.stderr.resume();
          const failed = () => {
            if (child === processHandle) child = undefined;
            for (const task of pending.values()) task.reject();
            pending.clear();
          };
          processHandle.on("error", failed);
          processHandle.on("exit", failed);
          return processHandle;
        })();
        try {
          return await starting;
        } finally {
          starting = undefined;
        }
      }
      server.httpServer?.once("close", () => {
        closing = true;
        child?.kill();
        builder?.kill();
      });
      server.middlewares.use("/__ruvie/catalog/live", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        if (
          req.method !== "POST" ||
          !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "") ||
          !/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host ?? "") ||
          req.headers.origin !== `http://${req.headers.host}` ||
          !req.headers["content-type"]?.startsWith("application/json")
        ) {
          res.statusCode = 403;
          res.end("{}");
          return;
        }
        try {
          let body = "";
          for await (const chunk of req) {
            body += chunk;
            if (Buffer.byteLength(body) > 16384) throw new Error("oversized");
          }
          const input = JSON.parse(body);
          if (!["search", "browse", "details", "novels", "metadata", "streamOptions", "movieCollection"].includes(input.op))
            throw new Error("operation");
          const id = ++sequence;
          const result = await new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
              pending.delete(id);
              reject();
            }, 90000);
            pending.set(id, {
              resolve: (v) => {
                clearTimeout(timer);
                resolve(v);
              },
              reject: () => {
                clearTimeout(timer);
                reject();
              },
            });
            void start()
              .then((processHandle) =>
                processHandle.stdin.write(
                  JSON.stringify({ ...input, id }) + "\n",
                ),
              )
              .catch(() => {
                pending.get(id)?.reject();
                pending.delete(id);
              });
          });
          res.end(JSON.stringify(result));
        } catch {
          res.statusCode = 503;
          res.end(
            JSON.stringify({
              error: {
                code: "SOURCE_UNAVAILABLE",
                message:
                  "Live catalog is unavailable. Restart the local preview and try again.",
                retryable: true,
              },
            }),
          );
        }
      });
      server.middlewares.use("/__ruvie/catalog", async (req, res) => {
        const origin = req.headers.origin;
        const host = req.headers.host;
        const allowedOrigin =
          !origin ||
          (Boolean(host) &&
            (origin === `http://${host}` || origin === `https://${host}`));
        if (req.method !== "GET" || !allowedOrigin) {
          res.statusCode = 403;
          res.end();
          return;
        }
        try {
          const data = await fs.readFile(
            new URL("../.toolchains/catalog-preview.json", import.meta.url),
            "utf8",
          );
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-store");
          res.end(data);
        } catch {
          res.statusCode = 404;
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-store");
          res.end("{}");
        }
      });
    },
  };
}
