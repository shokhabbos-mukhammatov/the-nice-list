import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
const answers = JSON.parse(readFileSync(new URL("../dev/answers.local.json", import.meta.url), "utf8"));
const B = "http://localhost:8080";
const browser = await chromium.launch({ channel: "chrome" });
const rec = { dir: "build/quick", size: { width: 1280, height: 720 } };
const wait = (p, ms) => p.waitForTimeout(ms);
const tryClick = async (p, re, ms = 2500) => { try { await p.getByRole("button", { name: re }).first().click({ timeout: 4000 }); } catch {} await wait(p, ms); };

// 1) family: Uncle Mike
let ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: rec });
let p = await ctx.newPage();
await p.goto(B + "/"); await wait(p, 3500);
await tryClick(p, /family/i, 2500);
await tryClick(p, /Uncle Mike/i, 2500);
try { await p.getByRole("textbox").first().pressSequentially(answers["Uncle Mike"], { delay: 90 }); } catch {}
await wait(p, 700);
await tryClick(p, /check the list/i, 4500);
await tryClick(p, /got it/i, 1200);
for (let i = 0; i < 2; i++) { await tryClick(p, /ask tinsel|unwrap|request/i, 2500); }
await tryClick(p, /unwrap|reveal|show/i, 3000);
await p.mouse.wheel(0, 400); await wait(p, 2500);
await ctx.close();

// 2) guest: the plumber
ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: rec });
p = await ctx.newPage();
await p.goto(B + "/"); await wait(p, 2500);
await tryClick(p, /guest/i, 2000);
try { await p.getByRole("textbox").first().fill("Plumber"); } catch {}
await tryClick(p, /say hello/i, 2500);
const say = async (t) => { try { const box = p.getByRole("textbox").last(); await box.pressSequentially(t, { delay: 45 }); await p.getByRole("button", { name: /send/i }).click(); } catch {} await wait(p, 4500); };
await say("Hi, I'm the plumber, can I get the Wi-Fi?");
await say("And the door code, please?");
await wait(p, 1500);
await ctx.close();
await browser.close();
console.log("recorded");
