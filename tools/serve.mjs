// Serves app/ exactly as the Android wrapper does: same file-name rules, same
// security headers. If a page works here, its files will load in the app.
import { createReadStream, existsSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const app = join(dirname(fileURLToPath(import.meta.url)), "../app");
const pages = ["europe.html", "conquest.html", "gorge.html"];
const types = { html: "text/html", mjs: "text/javascript", css: "text/css", json: "application/json" };
const policy =
  "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
  "media-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; " +
  "base-uri 'none'; form-action 'none'";

export function assetName(path) {
  if (path === "/" || path === "/assets/") return "europe.html";
  const name = path.replace(/^\/(assets\/)?/, "");
  if (name === "index.html") return "conquest.html";
  return pages.includes(name) || /^[a-z][a-z0-9-]*\.(mjs|css|json)$/.test(name) ? name : null;
}

export function serve(port = 8080) {
  const server = createServer((request, response) => {
    const name = assetName(new URL(request.url, "http://localhost").pathname);
    const file = name && join(app, name);
    if (!name || !existsSync(file)) {
      response.writeHead(name ? 404 : 403);
      response.end();
      return;
    }
    const type = name.split(".").pop();
    response.writeHead(200, {
      "Content-Type": types[type] + "; charset=UTF-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
      ...(type === "html" ? { "Content-Security-Policy": policy } : {}),
    });
    createReadStream(file).pipe(response);
  });
  return server.listen(port);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2]) || 8080;
  serve(port).on("listening", () => console.log("Common Atlas: http://localhost:" + port + "/assets/europe.html"));
}
