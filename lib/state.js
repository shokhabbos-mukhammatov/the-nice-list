// In-memory state persisted to data/state.json. Holds NO secret values: only who has what status.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";

import { pathToFileURL } from "node:url";

const FILE = process.env.NL_STATE_FILE ? pathToFileURL(process.env.NL_STATE_FILE) : new URL("../data/state.json", import.meta.url);

const empty = () => ({
  sessions: {}, // sid -> { kind: "family"|"guest", person?, chatId?, name?, revoked, blockedFor: [] }
  claims: {}, // person -> { sessions: [sid], at }
  attempts: {}, // attemptId -> { person, sid, at, status: "blocked"|"contested"|"allowed"|"rejected" }
  tries: {}, // `${sid}|${person}` -> wrong count
  wrongByPerson: {}, // person -> { count, lockedUntil }
  alerts: {}, // person -> [{ id, at, text, actions, attemptId, resolved }]
  chats: {}, // chatId -> { sid, name, messages: [{ from, text, at }] }
  grants: {}, // sid -> { ITEM: "pending_host"|"delivered"|"denied" }
  approvedBefore: {}, // person -> { ITEM: true }
  pending: {}, // requestId -> { type: "grant"|"contest", who, sid, person?, item?, attemptId?, reason, at, status }
  audit: [], // { at, actor, action, detail }
  recent: [], // { at, text } for the TV
  grinch: 0,
  swept: false,
});

let state = empty();
try {
  state = { ...empty(), ...JSON.parse(readFileSync(FILE, "utf8")) };
} catch {
  /* first run */
}

let timer = null;
export function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    mkdirSync(new URL("./", FILE), { recursive: true });
    writeFileSync(FILE, JSON.stringify(state, null, 2));
  }, 200);
}

export const get = () => state;
export const id = () => randomUUID().slice(0, 8);
export const now = () => new Date().toISOString();

export function reset() {
  state = empty();
  save();
}

export function audit(actor, action, detail = "") {
  state.audit.unshift({ at: now(), actor, action, detail: String(detail).slice(0, 300) });
  state.audit.length = Math.min(state.audit.length, 200);
  save();
}

export function recent(text) {
  state.recent.unshift({ at: now(), text });
  state.recent.length = Math.min(state.recent.length, 20);
  save();
}
