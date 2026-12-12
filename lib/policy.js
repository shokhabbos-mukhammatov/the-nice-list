// The Nice List rules: who may get what. Pure functions, no I/O, so they're easy to test.
import { createHash, timingSafeEqual, randomInt } from "node:crypto";

export const STOCKING_PREFIX = "Stocking: ";
export const HOUSE_ENV = "North Pole House";
export const MAX_TRIES_PER_PHONE = 3;
export const MAX_WRONG_PER_PERSON = 6; // across all phones, then the stocking locks for LOCK_MS
export const LOCK_MS = 5 * 60 * 1000;

// approval: "never" = instant, "first" = host approves the first time per person, "always" = every request.
// stranger: "auto" = Tinsel may give it alone (the cap), "approval" = host must approve, "never" = not for strangers.
// Everyday things a home shares over the holidays and at parties.
export const ITEMS = {
  VIP_WIFI: { label: "VIP Wi‑Fi", secret: "WIFI_VIP", approval: "never", stranger: "never" },
  REGULAR_WIFI: { label: "Guest Wi‑Fi", secret: "WIFI_REGULAR", approval: "never", stranger: "auto" },
  PARTY_PLAYLIST: { label: "Party playlist", secret: "PARTY_PLAYLIST", approval: "never", stranger: "auto" },
  TV_PIN: { label: "TV & casting PIN", secret: "TV_PIN", approval: "never", stranger: "approval" },
  NETFLIX: { label: "Netflix", secret: "NETFLIX", approval: "first", stranger: "approval" },
  DISNEY_PLUS: { label: "Disney+", secret: "DISNEY_PLUS", approval: "never", stranger: "approval" },
  PARKING: { label: "Parking gate code", secret: "PARKING_CODE", approval: "never", stranger: "approval" },
  GARAGE: { label: "Garage code", secret: "GARAGE_CODE", approval: "first", stranger: "never" },
  DOOR: { label: "Front door code", secret: "DOOR_CODE", approval: "always", stranger: "approval" },
  ALARM: { label: "Alarm code", secret: "ALARM_CODE", approval: "always", stranger: "never" },
  PRESENT_CLOSET: { label: "Present closet", secret: "PRESENT_CLOSET", approval: "always", stranger: "never" },
};
const NUMERIC = new Set(["DOOR_CODE", "GARAGE_CODE", "PARKING_CODE", "ALARM_CODE", "TV_PIN", "PRESENT_CLOSET"]);

export function normalizeAnswer(s) {
  return String(s ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const digest = (s) => createHash("sha256").update(s).digest();

export function answersMatch(given, expected) {
  const a = normalizeAnswer(given);
  const b = normalizeAnswer(expected);
  if (!a || !b) return false;
  return timingSafeEqual(digest(a), digest(b));
}

// Items a family member may ask for, from the ALLOW_<KEY> names in their stocking.
export function allowedItemsFromSecretNames(names) {
  return names
    .filter((n) => n.startsWith("ALLOW_"))
    .map((n) => n.slice("ALLOW_".length))
    .filter((k) => Object.hasOwn(ITEMS, k));
}

/** @returns {"deliver"|"needs_approval"|"denied"} */
export function decideFamily(item, allowedItems, approvedBefore) {
  const rule = Object.hasOwn(ITEMS, item) ? ITEMS[item] : null;
  if (!rule || !allowedItems.includes(item)) return "denied";
  if (rule.approval === "never") return "deliver";
  if (rule.approval === "first") return approvedBefore ? "deliver" : "needs_approval";
  return "needs_approval";
}

/** Strangers: the cap is enforced here, outside the AI. */
export function decideStranger(item) {
  const rule = Object.hasOwn(ITEMS, item) ? ITEMS[item] : null;
  if (!rule || rule.stranger === "never") return "denied";
  return rule.stranger === "auto" ? "deliver" : "needs_approval";
}

/** @returns {"new"|"same"|"conflict"} */
export function claimOutcome(existingClaim, sessionId) {
  if (!existingClaim) return "new";
  return existingClaim.sessions.includes(sessionId) ? "same" : "conflict";
}

const WORDS = ["Jingle", "Tinsel", "Snowy", "Holly", "Comet", "Cocoa", "Frosty", "Garland", "Sleigh", "Mistletoe", "Gingerbread", "Reindeer", "Candy", "Starlight"];
const pick = () => WORDS[randomInt(WORDS.length)];

/** A fresh festive value for a rotated secret. Door codes stay 4 digits. */
export function newSecretValue(secretName) {
  if (NUMERIC.has(secretName)) return String(randomInt(1000, 10000));
  return `${pick()}-${pick()}-${randomInt(1000, 10000)}`;
}
