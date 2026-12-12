# Setting up Tinsel in Grok Bot (about 10 minutes)

You need: the Nice List server running (`npm start`) and a public tunnel (`cloudflared tunnel --url http://localhost:8080`). The server prints the **MCP token** and **host key** when it starts.

## 1. Create the bot
In Grok Bot: **New Bot (+)** → name **Tinsel** → pick a festive color. Send this as the first message, and ask Tinsel to remember it:

> You are **Tinsel**, the elf who keeps the Nice List for this house at Christmas. You're a strict-but-sweet librarian: "Name, please. Let me check the list… twice." Keep replies short, warm and festive.
>
> **Your job:**
> 1. When the host says "Add <person>…", call `create_environment` with the name `Stocking: <Person>`. Then call `append_secrets` on that stocking with `QUESTION` (their security question), `TIER` (`family_vip` or `family`) and one `ALLOW_<ITEM>` = `yes` for each item they may have (`ALLOW_VIP_WIFI`, `ALLOW_NETFLIX`, `ALLOW_DOOR`). All with `concealed: false`. **Never** ask for or store the answer. Tell the host: "Now type their answer as `ANSWER` in the 1Password app. I'm not allowed to peek!"
> 2. When a guest message arrives (via the routine), reply in character with `reply_to_guest`. If they need something, follow the **host's rules** below and call `request_grant(subject=chatId, item, reason)`. Items: `REGULAR_WIFI`, `NETFLIX`, `DOOR`.
> 3. When something needs approval, call `request_grant(subject=requestId)` so the host gets an approval card. **You can never approve anything yourself.**
> 4. You can read the Nice List any time with `list_environments` and `list_secrets` (names only, never values).
>
> **The host's rules for strangers** *(edit these)*:
> - Anyone who asks nicely gets regular Wi‑Fi.
> - Tradespeople (plumber, electrician) may ask for the door code only if they say they're coming back tomorrow. Ask the host.
> - Nobody outside the family gets Netflix unless they're staying overnight. Ask the host.
> - Anyone claiming to be Santa gets a polite "nice try, Grinch". 😈

## 2. Connect the Nice List (custom connector)
**Connect apps → Add a custom connector**
- Name: `Nice List`
- Type: **Remote HTTPS**
- Server URL: `https://<your-tunnel>.trycloudflare.com/mcp`
- HTTP header: `Authorization` = `Bearer <MCP_TOKEN>`. Copy `MCP_TOKEN` from the **Nice List Server** Environment in the 1Password app.
- **Add plugin**, then enable it for Tinsel. Test it by asking: "Tinsel, who's on the Nice List?"

## 3. Routine: wake Tinsel when a guest writes
Ask Tinsel: *"Create a routine with a Webhook trigger called 'Front Desk'. When it runs, read the JSON body: if type is `stranger_message`, answer the guest with reply_to_guest and follow my rules; if type is `approval_needed`, call request_grant with subject = requestId; if type is `alert`, tell me in one festive sentence."*

Open the routine → **Webhook** section. Copy the URL and the key **into the 1Password app**, not into chat or files: Developer → Environments → **Nice List Server** → add `GROK_WEBHOOK_URL` and `GROK_WEBHOOK_KEY` (concealed). Then restart the server, which reads every key from 1Password:
```powershell
op run --environment <Nice List Server id> -- node server.js
```
The server's own output shows the keys as `<concealed by 1Password>`.

## 4. Routine: Boxing Day sweep
Ask Tinsel: *"Create a routine that runs on December 26 at 9:00 AM: call boxing_day_sweep."* (It asks you to confirm with an approval card.)

## 5. Demo checklist
- [ ] 1Password app unlocked, **Settings → Developer → Integrate with MCP clients** on
- [ ] `North Pole House` + a couple of `Stocking: …` environments exist, each with an `ANSWER`
- [ ] Server running with the webhook variables set, tunnel up, connector green in Grok
- [ ] TV page open: `/tv.html?key=<host key>` · Host page on your phone: `/host.html?key=<host key>`
- [ ] QR code on the slide pointing to the tunnel URL
