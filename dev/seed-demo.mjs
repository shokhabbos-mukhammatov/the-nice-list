// Seeds/repairs the demo stockings in 1Password in one process (one approval prompt).
// Demo data only. In the real flow Tinsel creates stockings via the 1Password MCP and the host types ANSWER in the app.
import { listEnvironments, listSecretsPublic, setSecret } from "../lib/onepassword.js";

const DEMO = [
  { person: "Grandma", QUESTION: "What did Grandpa call his dog?", TIER: "family_vip", ANSWER: "Biscuit", allow: ["VIP_WIFI", "NETFLIX"] },
  { person: "Aunt", QUESTION: "Where did we spend Christmas 2019?", TIER: "family", ANSWER: "Lake Tahoe", allow: ["VIP_WIFI"] },
];

const envs = await listEnvironments();
for (const d of DEMO) {
  const env = envs.find((e) => e.name === `Stocking: ${d.person}`);
  if (!env) { console.log(`missing env for ${d.person}; create it first`); continue; }
  const have = new Set((await listSecretsPublic(env.id)).map((r) => r.name));
  const want = { QUESTION: [d.QUESTION, false], TIER: [d.TIER, false], ANSWER: [d.ANSWER, true], ...Object.fromEntries(d.allow.map((a) => [`ALLOW_${a}`, ["yes", false]])) };
  for (const [name, [value, concealed]] of Object.entries(want)) {
    if (have.has(name)) continue;
    await setSecret(env.id, name, value, { concealed });
    console.log(`  + ${d.person}: ${name}${concealed ? " (concealed)" : ""}`);
  }
  console.log(`${d.person}: ${[...new Set([...have, ...Object.keys(want)])].join(", ")}`);
}
