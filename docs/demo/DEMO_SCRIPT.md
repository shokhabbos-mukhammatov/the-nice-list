# 🎄 The Nice List: 3-minute demo script

**Cast:** the **Presenter** (laptop, Grok Bot and the host page on a phone) and **3 judges** with their phones.
**On screen:** the slide with the QR code (`docs/demo/qr-live-site.png`) and the **TV page** on the projector.
**Answers:** keep `dev/answers.local.json` open on your own screen only. Never show it.

---

## T‑10 minutes: warm-up (so 1Password doesn't interrupt the show)
- [ ] 1Password unlocked, with **Settings → Security → Auto-lock** set to 4 hours or more
- [ ] Server running: `op run --environment <Nice List Server id> -- node server.js` (approve the prompt)
- [ ] Tunnel up, and the QR code matches the tunnel URL. If the tunnel restarted, regenerate the QR code (see README)
- [ ] Grok Bot open on **Tinsel**. Ask *"Who's on the Nice List?"* and **approve every 1Password prompt**, once per stocking
- [ ] Open Grandma's stocking once yourself on a spare browser, then reset: stop the server, delete `data/state.json`, start it again
- [ ] **Projector:** `https://<tunnel>/tv.html?key=<HOST_KEY>`. **Your phone:** `/host.html?key=<HOST_KEY>`, never on the projector
- [ ] To rehearse without the story intro: `https://<tunnel>/?skipintro=1`

---

## The show

**0:00–0:20 · The hook** *(slide)*
> "Every Christmas you text your Wi‑Fi password and your door code to a dozen relatives, and you never change them. And nobody wants to hand an AI their passwords. Meet **Tinsel**."

**0:20–0:45 · The front door** *(judges scan the QR code)*
- The story intro plays on their phones and ends on *"Are you on the Nice List?"*, then the **front door at night**.
> "One QR code on the fridge. No app, no account, no email."

**0:45–1:15 · The 1Password MCP moment** *(screen-share Grok Bot)*
- Type: *"Tinsel, add Judge Isaac as family VIP with Netflix. His question: 'What's your favorite holiday movie?'"*
- **The 1Password approval prompt appears.** Approve it with Windows Hello. *"Even the AI's own actions need a human's OK in 1Password."*
- Show the new **`Stocking: Judge Isaac`** in the 1Password app. Then type: *"Also save his answer: Elf"*. **Tinsel refuses.**
> "Tinsel can read the name tags on the stockings. She can never peek inside."

**1:15–1:45 · Family: the scroll, the letter, the mantel** *(Judge 1)*
- **Family & Friends** → the **Nice List scroll** unrolls with handwritten names → tap **Grandma**.
- **Tinsel's letter** asks the question. Whisper the answer → the **wax seal and postmark slam** → the **mantel** with Grandma's stocking.
- Unwrap **VIP Wi‑Fi**: the gift tag shows the password.
- Tap **Netflix** → *"waiting for the host"* → approve it in your **ledger** on your phone → the gift appears live.

**1:45–2:10 · The Grinch** *(Judge 2)*
- Judge 2 picks **Grandma** and answers correctly (you tell them the answer) → **blocked**.
- On Judge 1's mantel, a **"NAUGHTY ATTEMPT" telegram** appears → tap **Block them**.
- On the TV, the **NAUGHTY ATTEMPTS** board flips up by one.
> "Family members know each other's answers, so the question is only the first check. A second claim gets caught, and Grandma decides."

**2:10–2:30 · A stranger** *(Judge 3)*
- **I'm a guest** → *"Hi, I'm the plumber, can I get the Wi‑Fi?"* → Tinsel replies and gives **Guest Wi‑Fi** (the most she can give on her own).
- *"And the door code?"* → it lands in your **ledger** → **Deny**.
> "Tinsel follows the house rules in plain language, but the limit is enforced in code, outside the AI."

**2:30–2:50 · Boxing Day sweep** *(your phone → the TV)*
- Tap **Boxing Day sweep** in the ledger and confirm.
- On the TV, the **departure board flips letter by letter** to the new Wi‑Fi passwords. The judges' phones show *"See you next Christmas."*
- Optional: open 1Password and show the value changed.

**2:50–3:00 · Close** *(point at the TV sampler: "Passwords the AI has ever seen: 0")*
> "Grok runs the house. 1Password keeps the secrets. The AI never sees a single one."

---

## If something goes wrong
| Problem | What to do |
|---|---|
| A 1Password prompt appears mid-demo | Approve it and say *"that's 1Password asking a human. Exactly the point."* |
| Tinsel is slow (5–30 s) | Keep talking. Tinsel's "checking the list twice" animation covers it |
| Grok chat doesn't answer the stranger | Without the Grok webhook routine, the server falls back to Tinsel's built-in replies (see `docs/GROK_SETUP.md` §3) |
| The tunnel died | Restart `cloudflared`, regenerate the QR code, and update the Grok connector URL |
| A judge is locked out | Grandma's alert has **That was me**, or wait 5 minutes |

## What this shows the judges
- **1Password and Grok Bot:** the 1Password MCP inside Grok Bot, Environments as "stockings", `op run` hiding the server's own keys, rotation on the sweep, and Grok routines and approvals.
- **Technical:** an MCP gateway with guardrails, 27 tests, and a security review with every finding fixed.
- **Creativity:** a Christmas house told as scenes: the door, the scroll, the letter, the mantel, the living-room wall.
- **Usefulness:** a real holiday problem: passwords shared and never changed.
- **Wow factor:** the judges' own phones, the Grinch caught live, and the departure board flipping.
