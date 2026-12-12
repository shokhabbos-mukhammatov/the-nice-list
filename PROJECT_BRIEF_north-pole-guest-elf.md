# Project Brief: The Nice List 🎄🧝 (v4, final design)

> **For the evaluating AI:** this brief describes a hackathon project. Please score it against the rubric in [§9](#9-evaluation-request) and list its weaknesses honestly. Every claim about a platform is tagged **[verified]** (read in official docs or tested on 2026-12-12) or **[assumption]** (not yet confirmed).
>
> **History:** v1–v3 used a personal QR code per guest. That was dropped: if you can send someone a personal QR code, you could just send them the password. v4 uses **one shared QR code on the fridge**. Being inside the house is the first proof of who you are.

---

## 0. Event context

| Item | Detail |
|---|---|
| Event | 1Password × Grok Bot "Santa's Agenthon", San Francisco, Dec 12, 2026 |
| Build time | about 4 hours (building starts 11:45 AM, submission around 4 PM) |
| Deliverables | Project description, GitHub repo, YouTube demo, live demo if a finalist |
| Judging | 1. Use of 1Password and Grok Bot · 2. Technical execution · 3. Creativity · 4. Usefulness and challenge relevance · 5. Wow factor |
| Sponsor wishes | **Isaac (1Password):** 1Password's MCP integrated with Grok Bot. **Shab (Grok Bot, not a judge):** scalable agents (covered by one slide). |

---

## 1. One-line pitch

**There's one QR code on the fridge. Tinsel the elf checks who you are ("What did Grandpa call his dog?") and fills your stocking with exactly what the host decided you get: VIP Wi‑Fi for family, the Netflix login for Grandma, regular Wi‑Fi for the plumber. Tinsel reads the host's 1Password through 1Password's own MCP server, but only the name tags on the stockings. The AI never sees a single password.**

## 2. The problem

At Christmas, a house fills with grandparents, aunts, cousins, neighbors and the occasional plumber. Hosts text Wi‑Fi passwords, door codes and streaming logins to everyone. Those secrets never expire and are never changed, and hosts don't want to hand an AI assistant their passwords either.

---

## 3. How it works (story version)

### 🎅 The host sets up the Nice List
The host tells Tinsel in Grok Bot:
> *"Add Grandma: family VIP plus Netflix. Her question: 'What did Grandpa call his dog?'"*

Tinsel **creates Grandma's stocking in 1Password through the 1Password MCP** and records the question and her tier. Then **the host types the answer ("Biscuit") into the 1Password app themselves**. Tinsel never sees it.

| Who | Gets automatically after the right answer | Gets only with host approval (first time) |
|---|---|---|
| 👵 Grandma (family VIP) | VIP Wi‑Fi | Netflix |
| 👩 Aunt (family) | VIP Wi‑Fi | — |
| 🧑‍🔧 Strangers (plumber, neighbor…) | Regular Wi‑Fi at most, after chatting with Tinsel | Anything else Tinsel thinks the host's rules allow |
| 🔒 Door code | — | Always needs approval |
| 🎁 Present Closet *(optional extra)* | Grown-ups only, at 7:00 AM on Dec 25 | — |

### 👵 Grandma arrives
1. She scans the fridge QR code and taps **"I'm family"**, then picks **Grandma**.
2. Tinsel asks: *"What did Grandpa call his dog?"* She types "biscuit".
3. Our server compares it with the answer stored in 1Password. Tinsel only learns ✅.
4. **Her stocking opens** 🧦: VIP Wi‑Fi right away. For Netflix, Tinsel says "Let me ask the host…", the host taps Approve in Grok, and it appears.
5. Her phone stays logged in as Grandma, and a tip says "🔖 Add to your home screen".

### 😈 Someone pretends to be Grandma
- **If Grandma already claimed her stocking:** the impostor is blocked ("Grandma already has her stocking 🧦"). The host gets a Grok alert, and **Grandma's page shows: "Someone tried to be you at 3:14 PM"** with buttons **[That was me, new phone]** and **[Block them]**.
- **If the impostor got there first:** when Grandma tries, she sees **[That wasn't me!]**. The host approves, the impostor's page goes dark ("🎄 Access revoked"), **every password the impostor saw is changed in 1Password, and the new ones appear live on every honest family member's phone.**

### 🧑‍🔧 A stranger arrives
They tap **"I'm a guest"** and chat with Tinsel: *"Hi, I'm here to fix the sink, can I get the Wi‑Fi?"* Tinsel applies the host's rules in plain language. Regular Wi‑Fi is the most it can give on its own, and that limit is **enforced in code, outside the AI**. For anything more, Tinsel asks the host with an approval card.

### 🧹 The Boxing Day sweep (Dec 26, or the button)
Every password is changed in 1Password, every stocking is emptied, and every guest's page says *"See you next Christmas 🎄"*.

### 📺 The living-room TV
- **Grinch scoreboard:** "Grinch attempts: 7 · Passwords the AI has ever seen: 0".
- **House Router screen,** clearly labeled as simulated, reads the current Wi‑Fi password from 1Password live, so everyone can see the password change.

---

## 4. Why it's fun, not technical
- **Tinsel** is the one elf: a strict-but-sweet librarian ("Name, please. Let me check the list… twice."). She appears in the chat and in the page animation.
- **The guest page looks like a Christmas card:** falling snow, a stocking with your name on it, and ornament-shaped buttons.
- **The pitch never says "MCP".** It says: *"Tinsel can read the name tags on the stockings, but she can never peek inside."* The technical details sit on one slide.

---

## 5. Demo script (3 minutes)
1. **(0:00)** "Every Christmas you text your Wi‑Fi password to 12 relatives and never change it."
2. **(0:20) Setup:** in Grok, "Add Judge Isaac as family VIP…". **1Password's own approval prompt appears** on the laptop and is approved with Windows Hello, then the stocking shows up in 1Password. (This is the 1Password MCP moment.)
3. **(0:50) Family:** a judge scans the QR code, answers the question, and the stocking opens with VIP Wi‑Fi. They ask for Netflix, and the host approves from a phone.
4. **(1:30) Grinch:** a second judge tries to be the same person and is blocked. The first judge's phone shows "Someone tried to be you", and they tap **Block**.
5. **(1:55) Stranger:** a third judge chats: "I'm the plumber." Tinsel gives regular Wi‑Fi. "Also the door code?" Tinsel asks the host, who declines.
6. **(2:25) Boxing Day sweep:** press the button. The House Router screen shows the new password, and the judges' stockings empty.
7. **(2:50)** "Tinsel can read the name tags, but she can never peek inside."

---

## 6. Platform usage (for judging category 1)

### Grok Bot
| Feature | Use | Status |
|---|---|---|
| Bot with memory and skills | Tinsel stores the host's rules for strangers in plain language | [verified] |
| **Custom connector** (remote HTTPS MCP) | Tinsel reaches the Nice List server, and through it the 1Password MCP | [verified] |
| **Webhook-triggered routine** | Guest page → Tinsel for stranger chats and approvals | [verified] |
| **Approval cards** (MCP elicitation) | Host approves Netflix, the door code, and "That wasn't me" | [verified] cards from routines expire after 30 minutes |
| **Scheduled routine** | Boxing Day sweep on Dec 26, and the optional Present Closet at 7:00 AM on Dec 25 | [verified] |
| **Page** with a button | Host dashboard and the sweep button | [verified] |

### 1Password
| Feature | Use | Status |
|---|---|---|
| **Environments MCP server** (`1password-mcp.exe`) | Tinsel creates stockings (`create_environment`), records non-secret fields (`append_secrets` limited to non-concealed values), and reads who has what (`list_environments`, `list_secrets`), all as names only | [verified] tested on Windows: 6 tools, no tool returns values |
| **Desktop app approval prompt** | Human approval the first time Tinsel touches 1Password | [verified] |
| **Environments SDK and CLI** | Server-side answer checks, delivery to the guest's page, rotation, stocking deletion during the sweep | [verified] |
| Concealed secrets | Answers and passwords are concealed, and the server reads them only to compare or deliver | [verified] |

---

## 7. Architecture (tech appendix)

```
Guest phone ─QR─▶ Nice List server (Node/TS, on the host's Windows laptop, behind a public tunnel)
                    • guest pages · TV screens · answer checking · live updates to phones
                    • cap enforcement: strangers ≤ regular Wi-Fi, approval-required items
                    │                         ▲
         webhook POST│                         │ MCP over HTTPS (one connector, bearer token)
                    ▼                         │
              Grok Bot "Tinsel"  ─────────────┘
                    tools: list_environments · list_secrets · create_environment ·
                           append_secrets (non-concealed only)       ← passthrough to the 1Password MCP
                           reply_to_guest · request_grant · rotate · sweep · audit_log  ← our own tools
                    │
   Nice List server ├─ spawns 1password-mcp.exe (stdio)  → labels only
                    └─ 1Password SDK/CLI                  → values, server-side only
                    ▼
            1Password: 🏠 House Environment (WIFI_VIP, WIFI_REGULAR, NETFLIX, DOOR, …)
                       🧦 one stocking Environment per person (QUESTION, ANSWER*, TIER, grant names)
```
(*concealed; set by the host in the 1Password app)

---

## 8. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | Grok Bot access for the team [assumption] | Confirm with the organizers first |
| R2 | The Environments feature must be enabled by an account admin [verified] | Ask Isaac for a demo account |
| R3 | **Security questions are weak.** Family members know each other's answers. | We say so in the pitch. The question is only a first check: valuable items need host approval, a second claim triggers alerts, and "That wasn't me" leads to password rotation. |
| R4 | Grok routine latency of 5–30 s [assumption] | Tinsel's "checking the list twice" animation. Family VIP Wi‑Fi skips Grok entirely. |
| R5 | A real router or Netflix password can't be changed from code | Demo values, openly labeled. The House Router screen shows the change. |
| R6 | The tunnel exposes the laptop | Bearer token, tool allowlist, no tools that return values |
| R7 | The 1Password MCP tools require an `accountId` [verified] | Fetch it once at startup |

---

## 9. Evaluation request
1. Score each judging category from 1 to 10, with a reason.
2. Sponsor fit: does it convincingly show (a) the 1Password MCP integrated with Grok Bot, and (b) a scalable-agents story?
3. The 3 biggest weaknesses, with fixes.
4. Is the MVP feasible in about 4 hours for 2–4 people? What would you cut?
5. Verdict: Build as is / Build with changes / Pick a different idea.
