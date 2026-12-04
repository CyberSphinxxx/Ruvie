import fs from "node:fs/promises";
import type { Plugin } from "vite";

/** Expose only the sanitized metadata cache, only in the loopback dev server. */
export function catalogPreviewPlugin(): Plugin {
  return {
    name: "ruvie-local-catalog-preview",
    apply: "serve",
    configureServer(server) {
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
