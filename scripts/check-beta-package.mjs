// Inspect the release outputs independently of the development flags and tests.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const binary = process.argv[2];
assert.ok(binary, "Pass the packaged Studio executable");
const assets = "dist/assets";
const names = readdirSync(assets);
assert.ok(names.some(name => /^BrowserApp-.*\.js$/.test(name)), "Missing Browser");
assert.ok(!names.some(name => /^DawApp-/i.test(name)), "Unexpected DAW bundle");
for (const name of names.filter(name => name.endsWith(".js"))) {
  const chunk = readFileSync(join(assets, name), "utf8");
  assert.ok(!/app\.openDAW|@orion\/daw|Orion DAW|orion:daw|daw_midi_start/.test(chunk), "DAW reference in " + name);
}
const native = readFileSync(binary);
assert.ok(native.includes("orion_browser"), "Expected the Studio native browser command");
for (const marker of ["--orion-daw-audio-unit", "daw_audio_unit", "daw_midi_start", "daw_capture_start", "daw_write_file", "daw_keys_bank", "daw_flex_catalog"]) {
  assert.ok(!native.includes(marker), "Unexpected native DAW entry point " + marker);
}
console.log("Verified the beta frontend and native package exclude Orion DAW.");
