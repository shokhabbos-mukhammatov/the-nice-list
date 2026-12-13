// Screenshots every page at every screen size with headless Chrome, plus one contact sheet to review them.
// Usage: node dev/screenshots.mjs [baseUrl] [hostKey]
//   default: the mock server (http://localhost:8787, key "elf"); against the real server pass its URL and HOST_KEY.
// Output: dev/screens/<page>-<w>x<h>.png and dev/screens/index.html (git-ignored).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const base = (process.argv[2] || "http://localhost:8787").replace(/\/$/, "");
const key = process.argv[3] || "elf";
const out = fileURLToPath(new URL("./screens/", import.meta.url));
mkdirSync(out, { recursive: true });

const CHROME = [
  process.env.CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
].find((p) => p && existsSync(p));
if (!CHROME) throw new Error("No Chrome/Edge found; set CHROME=/path/to/chrome");

const SIZES = [[360, 740], [390, 844], [768, 1024], [1280, 800], [1440, 900], [1920, 1080]];
const PAGES = [
  { name: "intro", path: "/", sizes: [[390, 844], [1440, 900]] },
  { name: "welcome", path: "/?skipintro=1", sizes: SIZES },
  { name: "tv", path: `/tv.html?key=${encodeURIComponent(key)}`, sizes: SIZES.filter(([w]) => w >= 1280) },
  { name: "host", path: `/host.html?key=${encodeURIComponent(key)}`, sizes: SIZES },
];

const profile = mkdtempSync(join(tmpdir(), "nicelist-shots-")); // never touch your real browser profile
const shots = [];
for (const page of PAGES) {
  for (const [w, h] of page.sizes) {
    const file = `${page.name}-${w}x${h}.png`;
    execFileSync(CHROME, [
      "--headless=new", "--hide-scrollbars", "--disable-gpu", `--user-data-dir=${profile}`,
      `--window-size=${w},${h}`, "--virtual-time-budget=9000", `--screenshot=${join(out, file)}`, base + page.path,
    ], { stdio: "ignore", timeout: 60_000 });
    shots.push({ page: page.name, w, h, file });
    console.log(`  ${file}`);
  }
}

const card = (s) => `<figure><img src="${s.file}" loading="lazy" style="width:${Math.min(s.w, 480) * 0.6}px"><figcaption>${s.page} · ${s.w}×${s.h}</figcaption></figure>`;
writeFileSync(join(out, "index.html"), `<!doctype html><meta charset="utf-8"><title>Nice List screenshots</title>
<style>body{font:14px system-ui;background:#111;color:#ddd;margin:24px}h2{margin:32px 0 8px}div{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start}
figure{margin:0}img{border:1px solid #333;display:block}figcaption{margin-top:4px;color:#999}</style>
${PAGES.map((p) => `<h2>${p.name}</h2><div>${shots.filter((s) => s.page === p.name).map(card).join("")}</div>`).join("")}`);
console.log(`Contact sheet: ${join(out, "index.html")}`);
