# Design review checklist

## 1. Static screenshots (about 2 minutes)
```powershell
node dev/screenshots.mjs                      # mock server: http://localhost:8787, key "elf"
node dev/screenshots.mjs https://<tunnel> <HOST_KEY>   # real server
```
Open `dev/screens/index.html` to see every page at every size. Sizes: **360×740 · 390×844 · 768×1024 · 1280×800 (laptop) · 1440×900 · 1920×1080**.

For each screenshot, check:
- [ ] Nothing cut off, and no horizontal scrollbar
- [ ] Phones: text at least 14px, buttons at least 44px tall and reachable with a thumb
- [ ] Laptop and desktop: the scene uses the width, with no tiny phone card floating in a void
- [ ] **No emoji** anywhere
- [ ] Fonts: storybook headings, handwriting for names and notes, typewriter for codes. **No Fraunces, Manrope or Inter**
- [ ] Decoration in all three layers: foreground (garland, holly), middle (the scene), background (stage, snow, village)

## 2. Interactive flows (mock: use `/dev` to simulate events)
Run at **390×844** and **1280×800**:

| Flow | Pass when |
|---|---|
| Story intro → SKIP | Lines fade in. SKIP jumps straight to the door |
| Family → scroll → name | The scroll unrolls, names are handwritten, the tapped name is underlined in red |
| Wrong answer ×3 | A friendly "not on my list" message, tries count down, then locked |
| Right answer | Wax seal and postmark slam, then the mantel with the stocking named on its cuff |
| Unwrap a gift | Ribbon, lid lifts in 3D, the tag shows the code in typewriter type, copy works |
| Pending → approved | "Waiting for the host" tag, then the gift appears live |
| Second claim | The "NAUGHTY ATTEMPT" telegram appears on the mantel, and That was me / Block them works |
| Contest ("That wasn't me!") | Waiting state, then the old phone goes dark and the new one gets the stocking |
| Guest chat | Notes on twine, typed replies, guest Wi‑Fi arrives as a gift |
| Revoked / swept | The dark "Access revoked" screen / "See you next Christmas" |
| TV (1920×1080, 1280×800) | The naughty board flips, the router board flips letter by letter on a sweep, notes slide in |
| Host (390×844) | Approve and Deny stamp and collapse, the sweep confirmation works, Escape cancels |

## 3. Quality gates
- [ ] Browser console has no errors on every page
- [ ] **Reduced motion** (Windows: Settings → Accessibility → Visual effects → Animation effects off): everything still works, with fades instead of motion
- [ ] No secrets in the address bar or local storage (DevTools → Application)
- [ ] `npm test` passes
- [ ] No credentials in the repo: answers stay in `dev/answers.local.json` (git-ignored)
