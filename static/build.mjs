// Builds the standalone Lending CRM into ONE self-contained ../index.html
// (inline JS + CSS, no external requests), so it works opened as a file,
// served from any static host, and under a subpath like GitHub Pages'
// /<repo>/ — no server, no routing, no asset paths to break.
//
// Usage:  cd static && bun install && bun run build
import tailwind from "bun-plugin-tailwind";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const outdir = path.join(here, ".build-tmp");

await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });

const result = await Bun.build({
  entrypoints: [path.join(here, "src/main.tsx")],
  outdir,
  target: "browser",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [tailwind],
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

let js = "";
let css = "";
for (const output of result.outputs) {
  const text = await readFile(output.path, "utf8");
  if (output.path.endsWith(".css")) css += text;
  else if (output.path.endsWith(".js")) js += text;
}
if (!js) throw new Error("build produced no JS bundle");
if (!css) throw new Error("build produced no CSS bundle (Tailwind plugin)");

// Keep the inline blocks from terminating early if the bundle ever
// contains these literal sequences.
js = js.replaceAll("</script", "<\\/script");
css = css.replaceAll("</style", "<\\/style");

const favicon =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
      '<rect width="64" height="64" rx="14" fill="#0b6e4f"/>' +
      '<text x="32" y="44" font-family="Arial,sans-serif" font-size="34" ' +
      'font-weight="bold" fill="#ffffff" text-anchor="middle">₹</text></svg>',
  );

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="color-scheme" content="light dark" />
    <meta name="description" content="Lending CRM — loan leads, pipeline, EMI schedules and collections. Standalone: runs entirely in your browser, data saved locally." />
    <link rel="icon" href="${favicon}" />
    <title>Lending CRM</title>
    <style>${css}</style>
  </head>
  <body>
    <div id="root"></div>
    <noscript>Lending CRM needs JavaScript enabled to run.</noscript>
    <script>${js}</script>
  </body>
</html>
`;

const target = path.join(here, "..", "index.html");
await writeFile(target, html);
await rm(outdir, { recursive: true, force: true });
console.log(
  `Wrote ${target} (${(html.length / 1024).toFixed(0)} KiB, JS ${(js.length / 1024).toFixed(0)} KiB + CSS ${(css.length / 1024).toFixed(0)} KiB inlined)`,
);
