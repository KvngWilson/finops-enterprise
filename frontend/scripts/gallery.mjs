import { readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// Local review only: no automatic publishing or copying of screenshots.
const directory = new URL("../screenshots/", import.meta.url);
const entries = await readdir(directory, { withFileTypes: true }).catch(error => {
  if (error.code === "ENOENT") return [];
  throw error;
});
const captures = entries.filter(entry => entry.isFile() && /^(operations|identity|analytics)-[a-z0-9-]+\.png$/i.test(entry.name))
  .map(entry => entry.name).sort();
if (!captures.length) throw new Error("No portfolio captures found. Run npm run screenshots against a disposable test deployment first.");
const escape = text => text.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const cards = captures.map(name => {
  const title = escape(name.replace(/\.png$/i, "").replaceAll("-", " "));
  const url = encodeURIComponent(name);
  return `<figure><a href="${url}"><img loading="lazy" src="${url}" alt="${title}"></a><figcaption>${title}</figcaption></figure>`;
}).join("\n");
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FinOps Enterprise — Screenshot review</title><style>body{margin:0;font:15px system-ui;background:#f3f6fa;color:#172d46}header{background:#102e4c;color:white;padding:24px}main{padding:24px;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:18px}figure{margin:0;padding:12px;border:1px solid #dce4ec;border-radius:8px;background:white}img{width:100%;height:220px;object-fit:contain;background:#edf3fb}figcaption{padding-top:8px}a:focus-visible{outline:3px solid #d5a843}</style></head><body><header><h1>FinOps Enterprise</h1><p>Local screenshot review · ${captures.length} captures</p><p>Review every image for sensitive information before sharing. These are not visual-regression approvals.</p></header><main>${cards}</main></body></html>`;
await writeFile(new URL("index.html", directory), html, "utf8");
console.log(`Local gallery: ${fileURLToPath(new URL("index.html", directory))}`);
