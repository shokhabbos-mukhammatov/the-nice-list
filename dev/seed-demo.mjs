// Seeds the demo house and the Nice List into 1Password in one process (one approval prompt).
// People, questions and permissions live here. ANSWERS never do: they come from dev/answers.local.json
// (git-ignored), e.g. { "Grandma": "..." }, so the public repo can't be used to claim a stocking.
// In the real flow Tinsel creates stockings via the 1Password MCP and the host types ANSWER in the app.
import { readFileSync } from "node:fs";
import { listEnvironments, listSecretsPublic, setSecret, createEnvironment } from "../lib/onepassword.js";

const HOUSE = {
  WIFI_VIP: "Jingle-Bells-Rock-2026",
  WIFI_REGULAR: "Frosty-Guest-Net-25",
  PARTY_PLAYLIST: "Sleigh-Ride-Party-Mix",
  TV_PIN: "4821",
  NETFLIX: "santa@northpole.example / Rudolph-Red-Nose-9",
  DISNEY_PLUS: "santa@northpole.example / Frozen-Fractals-7",
  PARKING_CODE: "2512",
  GARAGE_CODE: "7781",
  DOOR_CODE: "1225",
  ALARM_CODE: "9090",
  PRESENT_CLOSET: "4242",
};

const PEOPLE = [
  { person: "Grandma", TIER: "family_vip", QUESTION: "What did Grandpa call his dog?", allow: ["VIP_WIFI", "NETFLIX", "TV_PIN", "DOOR", "PRESENT_CLOSET"] },
  { person: "Grandpa", TIER: "family_vip", QUESTION: "What did Grandma bake every Christmas Eve?", allow: ["VIP_WIFI", "NETFLIX", "TV_PIN", "GARAGE", "DOOR"] },
  { person: "Sister Sarah", TIER: "family_vip", QUESTION: "Which song did we always sing on Christmas road trips?", allow: ["VIP_WIFI", "NETFLIX", "DOOR", "ALARM", "PRESENT_CLOSET"] },
  { person: "Aunt", TIER: "family", QUESTION: "Where did we spend Christmas 2019?", allow: ["VIP_WIFI", "DISNEY_PLUS"] },
  { person: "Uncle Mike", TIER: "family", QUESTION: "What was the name of your first car?", allow: ["VIP_WIFI", "PARKING", "GARAGE"] },
  { person: "Cousin Lily", TIER: "family", QUESTION: "What did we name the snowman in 2018?", allow: ["VIP_WIFI", "DISNEY_PLUS", "PARTY_PLAYLIST"] },
  { person: "Alex", TIER: "friend", QUESTION: "Where did we first meet?", allow: ["VIP_WIFI", "PARTY_PLAYLIST", "PARKING"] },
  { person: "Mrs. Kim", TIER: "neighbor", QUESTION: "What's the name of the cat you feed when we travel?", allow: ["DOOR", "ALARM"] },
];

let answers = {};
try {
  answers = JSON.parse(readFileSync(new URL("./answers.local.json", import.meta.url), "utf8"));
} catch {
  console.log("No dev/answers.local.json: stockings get no ANSWER (type them in the 1Password app instead).");
}

const envs = await listEnvironments();
const ensureEnv = async (name) => envs.find((e) => e.name === name)?.id ?? (await createEnvironment(name));

const houseId = await ensureEnv("North Pole House");
const haveHouse = new Set((await listSecretsPublic(houseId)).map((r) => r.name));
for (const [name, value] of Object.entries(HOUSE)) {
  if (haveHouse.has(name)) continue;
  await setSecret(houseId, name, value, { concealed: true });
  console.log(`  + House: ${name}`);
}

for (const p of PEOPLE) {
  const id = await ensureEnv(`Stocking: ${p.person}`);
  const have = new Set((await listSecretsPublic(id)).map((r) => r.name));
  const notes = { QUESTION: p.QUESTION, TIER: p.TIER, ...Object.fromEntries(p.allow.map((a) => [`ALLOW_${a}`, "yes"])) };
  for (const [name, value] of Object.entries(notes)) {
    if (!have.has(name)) await setSecret(id, name, value, { concealed: false });
  }
  if (answers[p.person]) await setSecret(id, "ANSWER", answers[p.person], { concealed: true }); // always (re)set from the local file
  console.log(`${p.person}: ${p.allow.join(", ")}${answers[p.person] ? " + answer" : " (no answer yet)"}`);
}
