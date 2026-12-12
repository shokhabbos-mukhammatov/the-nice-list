// A tiny stand-in for the 1Password CLI, used only by test/server.test.js.
// Supports exactly the `op` commands lib/onepassword.js runs. Data lives in the JSON file at $FAKE_OP_DB.
import { readFileSync, writeFileSync } from "node:fs";

const db = JSON.parse(readFileSync(process.env.FAKE_OP_DB, "utf8"));
const args = process.argv.slice(2).filter((a) => a !== "--format" && a !== "json");
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const out = (x) => process.stdout.write(JSON.stringify(x));
const stdin = () => JSON.parse(readFileSync(0, "utf8")).value;
const save = () => writeFileSync(process.env.FAKE_OP_DB, JSON.stringify(db));
const env = (id) => db.envs.find((e) => e.id === id) ?? process.exit(1);

const [a, b, c, d] = args;
if (a === "account" && b === "get") out({ id: "FAKEACCOUNT" });
else if (a === "environment" && b === "list") out(db.envs.map(({ id, name }) => ({ id, name })));
else if (a === "environment" && b === "secret" && c === "list") {
  const reveal = args.includes("--reveal");
  out(Object.entries(env(d).secrets).map(([name, s]) => ({ name, concealed: s.concealed, value: s.concealed && !reveal ? "[use --reveal to reveal]" : s.value })));
} else if (a === "environment" && b === "secret" && c === "get") {
  const s = env(flag("--environment")).secrets[d];
  if (!s) { process.stderr.write("no such secret"); process.exit(1); }
  out({ name: d, value: args.includes("--reveal") || !s.concealed ? s.value : "[use --reveal to reveal]", concealed: s.concealed });
} else if (a === "environment" && b === "secret" && (c === "edit" || c === "create")) {
  const e = env(flag("--environment"));
  if (c === "edit" && !e.secrets[d]) { process.stderr.write("no such secret"); process.exit(1); }
  e.secrets[d] = { value: stdin(), concealed: c === "create" ? !args.includes("--concealed=false") : e.secrets[d].concealed };
  save();
  out({ name: d });
} else {
  process.stderr.write(`fake op: unsupported ${args.join(" ")}`);
  process.exit(2);
}
