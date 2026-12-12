// Thin wrapper over the 1Password CLI (`op`, desktop-app sign-in).
// Values only travel through stdin/stdout of `op`, never as command arguments, and are never logged.
import { spawn } from "node:child_process";

const OP = process.env.OP_BIN || "op";
const OP_PREFIX = process.env.OP_PREFIX_ARGS ? JSON.parse(process.env.OP_PREFIX_ARGS) : []; // tests: OP_BIN=node + fake-op script

function runOp(args, stdin) {
  return new Promise((resolve, reject) => {
    const child = spawn(OP, [...OP_PREFIX, ...args], { windowsHide: true });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => {
      // Error text from op never contains secret values, but keep it short anyway.
      if (code !== 0) return reject(new Error(`op ${args[0]} ${args[1] ?? ""} failed: ${err.trim().slice(0, 200)}`));
      resolve(out);
    });
    if (stdin !== undefined) child.stdin.end(stdin);
    else child.stdin.end();
  });
}

const json = async (args, stdin) => {
  const out = await runOp([...args, "--format", "json"], stdin);
  return out.trim() ? JSON.parse(out) : null;
};

export async function getAccountId() {
  if (process.env.OP_ACCOUNT_ID) return process.env.OP_ACCOUNT_ID;
  return (await json(["account", "get"])).id;
}

/** @returns {Promise<{id:string,name:string}[]>} */
export async function listEnvironments() {
  return ((await json(["environment", "list"])) ?? []).map(({ id, name }) => ({ id, name }));
}

export async function createEnvironment(name) {
  return (await json(["environment", "create", name])).id;
}

export async function findEnv(name) {
  return (await listEnvironments()).find((e) => e.name === name) ?? null;
}

/** Names plus values of NON-concealed secrets only (e.g. QUESTION, TIER). Concealed values are never read here. */
export async function listSecretsPublic(envId) {
  const rows = (await json(["environment", "secret", "list", envId])) ?? [];
  return rows.map(({ name, concealed, value }) => ({ name, concealed, value: concealed ? undefined : value }));
}

/** Server-only: all values of an environment in one call, as { NAME: value }. Never pass to Grok or a log. */
export async function getAllSecrets(envId) {
  const rows = (await json(["environment", "secret", "list", envId, "--reveal"])) ?? [];
  return Object.fromEntries(rows.map(({ name, value }) => [name, value]));
}

/** Server-only: returns a secret value. Never pass the result to Grok or a log. */
export async function getSecret(envId, name) {
  const row = await json(["environment", "secret", "get", name, "--environment", envId, "--reveal"]);
  return row?.value ?? null;
}

export async function setSecret(envId, name, value, { concealed = true } = {}) {
  const body = JSON.stringify({ value });
  try {
    await runOp(["environment", "secret", "edit", name, "-", "--environment", envId], body);
  } catch {
    await runOp(["environment", "secret", "create", name, "-", "--environment", envId, `--concealed=${concealed}`], body);
  }
}
