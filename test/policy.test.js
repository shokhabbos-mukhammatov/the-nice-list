import { test } from "node:test";
import assert from "node:assert/strict";
import {
  answersMatch, normalizeAnswer, decideFamily, decideStranger, claimOutcome,
  allowedItemsFromSecretNames, newSecretValue,
} from "../lib/policy.js";

test("answers match ignoring case, spaces and punctuation", () => {
  assert.equal(normalizeAnswer("  Biscuit! "), "biscuit");
  assert.ok(answersMatch("biscuit", "Biscuit"));
  assert.ok(answersMatch("Mr. Biscuit", "mr biscuit"));
  assert.ok(!answersMatch("biscuits", "Biscuit"));
  assert.ok(!answersMatch("", ""), "empty never matches");
  assert.ok(!answersMatch("x", undefined));
});

test("family members only get what their stocking allows", () => {
  const allowed = allowedItemsFromSecretNames(["QUESTION", "TIER", "ALLOW_VIP_WIFI", "ALLOW_NETFLIX", "ALLOW_BOGUS"]);
  assert.deepEqual(allowed, ["VIP_WIFI", "NETFLIX"]);
  assert.equal(decideFamily("VIP_WIFI", allowed, false), "deliver");
  assert.equal(decideFamily("NETFLIX", allowed, false), "needs_approval");
  assert.equal(decideFamily("NETFLIX", allowed, true), "deliver");
  assert.equal(decideFamily("DOOR", allowed, true), "denied", "not in stocking");
  assert.equal(decideFamily("DOOR", [...allowed, "DOOR"], true), "needs_approval", "door always asks");
  assert.equal(decideFamily("NOPE", allowed, true), "denied");
});

test("strangers are capped at regular Wi-Fi without the host", () => {
  assert.equal(decideStranger("REGULAR_WIFI"), "deliver");
  assert.equal(decideStranger("VIP_WIFI"), "denied");
  assert.equal(decideStranger("NETFLIX"), "needs_approval");
  assert.equal(decideStranger("DOOR"), "needs_approval");
  assert.equal(decideStranger("__proto__"), "denied");
  assert.equal(decideStranger("toString"), "denied");
});

test("party and home items follow their rules", () => {
  assert.equal(decideStranger("PARTY_PLAYLIST"), "deliver", "party guests get the playlist");
  assert.equal(decideStranger("ALARM"), "denied", "never the alarm for strangers");
  assert.equal(decideStranger("PRESENT_CLOSET"), "denied");
  assert.equal(decideStranger("GARAGE"), "denied");
  assert.equal(decideStranger("PARKING"), "needs_approval");
  assert.equal(decideFamily("GARAGE", ["GARAGE"], false), "needs_approval", "garage: first time asks");
  assert.equal(decideFamily("GARAGE", ["GARAGE"], true), "deliver");
  assert.equal(decideFamily("ALARM", ["ALARM"], true), "needs_approval", "alarm always asks");
  assert.equal(decideFamily("DISNEY_PLUS", ["DISNEY_PLUS"], false), "deliver");
  assert.match(newSecretValue("GARAGE_CODE"), /^\d{4}$/);
  assert.match(newSecretValue("TV_PIN"), /^\d{4}$/);
});

test("second claim from another phone is a conflict", () => {
  assert.equal(claimOutcome(undefined, "s1"), "new");
  assert.equal(claimOutcome({ sessions: ["s1"] }, "s1"), "same");
  assert.equal(claimOutcome({ sessions: ["s1"] }, "s2"), "conflict");
});

test("rotated values are fresh and door codes stay numeric", () => {
  assert.match(newSecretValue("DOOR_CODE"), /^\d{4}$/);
  assert.match(newSecretValue("WIFI_VIP"), /^[A-Za-z]+-[A-Za-z]+-\d{4}$/);
});
