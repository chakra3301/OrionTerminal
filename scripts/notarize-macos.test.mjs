import assert from "node:assert/strict";
import { test } from "node:test";
import { requireAccepted, signingIdentity } from "./notarize-macos.mjs";

const fingerprint = "AB".repeat(20);
const team = "A234567890";
const identity = (type, id = team) => '  1) ' + fingerprint + ' "' + type + ': Example (' + id + ')"';
const developer = identity("Developer ID Application");

test("direct distribution selects the Developer ID Application identity for exactly one team", () => {
  const list = [identity("Apple Distribution"), identity("Developer ID Installer"),
    identity("Developer ID Application", "B234567890"), developer, "  4 valid identities found"].join("\n");
  assert.equal(signingIdentity(list, team), fingerprint);
});

test("never falls back to development, ad hoc, another team, or an ambiguous key", () => {
  for (const list of ["", identity("Apple Development"), identity("Apple Distribution"),
    identity("Developer ID Installer"), identity("Developer ID Application", "B234567890"),
    developer + "\n" + developer]) {
    assert.throws(() => signingIdentity(list, team), /Expected one valid/);
  }
  assert.throws(() => signingIdentity(developer, ""), /team ID/);
});

test("only an Accepted response for the submitted DMG permits stapling", () => {
  const id = "matching";
  requireAccepted({ id, status: "Accepted" }, id);
  for (const status of ["Invalid", "Rejected", "In Progress", undefined]) {
    assert.throws(() => requireAccepted({ id, status }, id), /did not accept/);
  }
  assert.throws(() => requireAccepted({ id: "other", status: "Accepted" }, id), /did not accept/);
});
