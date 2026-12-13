# 🎄 The Nice List

**Tinsel the elf hands out holiday passwords to your guests, without the AI ever seeing a single one.**

*1Password × Grok Bot "Santa's Agenthon", San Francisco, Dec 12, 2026*

At Christmas the house fills with grandparents, aunts, cousins and the occasional plumber. Everyone wants the Wi‑Fi, the Netflix login and the door code, so hosts text those secrets around and never change them afterwards.

**The Nice List** puts one QR code on the fridge. **Tinsel**, a Grok Bot elf, checks who you are and fills your stocking with exactly what the host decided you get. Every secret lives in **1Password**, and Tinsel reads it through **1Password's own MCP server**, but only the *name tags* on the stockings. She can never peek inside.

---

## 🎅 How it works

| Christmas idea | What really happens |
|---|---|
| 🧦 **Stocking** | Each family member has their own **1Password Environment** (`Stocking: Grandma`) listing what they may have |
| 📜 **The Nice List** | Tinsel reads the stockings with the **1Password MCP** (`list_environments`, `list_secrets`): names only, never values |
| ❓ **"What did Grandpa call his dog?"** | The answer is a **concealed** 1Password secret that the host typed. Our server checks it, and Tinsel only learns ✅ or ❌ |
| 😈 **The Grinch** | Someone else answers Grandma's question correctly? Blocked. Grandma's phone shows *"Someone tried to be you"* with **[That was me]** / **[Block them]** |
| 🙅 **"That wasn't me!"** | If the impostor got there first, the host approves, the impostor's phone goes dark, **every password they saw is changed in 1Password**, and honest phones update live |
| 🧑‍🔧 **Strangers** | They chat with Tinsel, who applies the host's rules in plain language. **Regular Wi‑Fi is the most she can give on her own**, a limit enforced in code outside the AI. For anything more, she asks the host with a Grok approval card |
| 🧹 **Boxing Day sweep** | Every house password is changed in 1Password and every stocking is emptied. *"See you next Christmas 🎄"* |

## 🔐 Why the AI never sees a secret

- Secret values travel **only** 1Password → our server → the guest's own browser. Not to Grok, not to logs, not to the state file.
- Tinsel's tools (our MCP gateway in front of `1password-mcp`) **cannot return values**, and results are scrubbed as a second safeguard.
- Tinsel **can't** write an `ANSWER`, write anything concealed, touch the House, create anything not named `Stocking: …`, or approve her own requests. Approvals come only from a human: a Grok approval card or the host page.
- The server's own keys live in a 1Password Environment and are injected with `op run`. Its output even shows them as `<concealed by 1Password>`.

## 🧱 Architecture

```
Guest phone ─QR─▶ Nice List server (Node, on the host's laptop, public via Cloudflare tunnel)
                    guest pages · TV scoreboard · host page · answer checks · live updates (SSE)
                    │                              ▲
            webhook │                              │ MCP over HTTPS (Bearer token)
                    ▼                              │
              Grok Bot "Tinsel" ──────────────────┘
                    tools: list_environments · list_secrets · create_environment · append_secrets   ← 1Password MCP (filtered)
                           reply_to_guest · request_grant · list_pending_approvals · boxing_day_sweep · audit_log
                    │
   Nice List server ├─ 1password-mcp (stdio) ......... labels only
                    └─ op CLI (desktop app sign-in) .... values, server-side only
                    ▼
            1Password Environments: 🏠 North Pole House · 🧦 Stocking: <Person> · 🔧 Nice List Server
```

## 🚀 Run it (Windows, Mac or Linux)

You need Node 20+, the 1Password desktop app (Settings → Developer → *Integrate with 1Password CLI* and *Integrate with MCP clients* turned on), `op` CLI 2.43+, and Grok Bot.

```powershell
npm install
node dev/seed-demo.mjs        # demo stockings (Grandma, Aunt), assuming the Environments exist
op run --environment <Nice List Server id> -- node server.js
cloudflared tunnel --url http://localhost:8080
```
Then connect Tinsel in Grok Bot: see **[docs/GROK_SETUP.md](docs/GROK_SETUP.md)**.

The free tunnel address changes when the tunnel restarts. Regenerate the QR code for the slide with:
```powershell
npx -y qrcode@1.5.4 -t png -e H -m 2 -w 1200 -d "#173d2c" -l "#f4ead5" -o docs/demo/qr-live-site.png "https://<tunnel>"
```
Demo flow: **[docs/demo/DEMO_SCRIPT.md](docs/demo/DEMO_SCRIPT.md)** · Design review: **[docs/demo/REVIEW_CHECKLIST.md](docs/demo/REVIEW_CHECKLIST.md)** (`node dev/screenshots.mjs`)

| Page | URL |
|---|---|
| Guests (the QR code) | `https://<tunnel>/` |
| Living-room TV | `/tv.html?key=<HOST_KEY>` |
| Host page | `/host.html?key=<HOST_KEY>` |

## 🧪 Tests
```powershell
npm test
```
23 tests: the security rules, the MCP gateway (fake 1Password and fake Grok, covering refusals, accountId injection, value scrubbing and elicitation approvals), and the full server flow against a fake `op`. The flow covers claims, second claims, "That wasn't me!" with password changes, the stranger limit, host-only endpoints and the sweep.

## 📁 Layout
```
server.js              HTTP + SSE + routes, the core flows
lib/policy.js          who may get what (pure, tested)
lib/mcp-gateway.js     Grok ↔ 1Password MCP gateway with guardrails
lib/onepassword.js     op CLI wrapper (values only via stdin/stdout)
lib/state.js           sessions/claims/grants: no secret values
lib/grok.js            wakes Tinsel via the Grok Bot webhook routine
public/                festive guest page, TV, host page
docs/                  build contract, Grok setup guide
PROJECT_BRIEF_north-pole-guest-elf.md   the full pitch and design
```

## ⚠️ Honest limits
- Security questions are a weak factor on their own, because family members know each other's answers. That's why valuable items need host approval, second claims trigger alerts, and "That wasn't me" changes the passwords.
- Passwords are demo values. The "House Router" on the TV is simulated. We can't change a real router's password from here.
- The free Cloudflare tunnel address changes whenever the tunnel restarts.

## 👥 Contributors

| | Role |
|---|---|
| **Shokhabbos Mukhammatov** ([@shokhabbos-mukhammatov](https://github.com/shokhabbos-mukhammatov)) | Idea, design and build |
| **Grok** (xAI, via Grok Bot · GitHub identity [@cursoragent](https://github.com/cursoragent)) | Tinsel's brain: runs the Nice List, chats with guests, asks the host for approvals |

Built with Grok Bot and 1Password Environments + the 1Password MCP server. 🎄
