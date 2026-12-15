import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const tauri = fileURLToPath(new URL("../src-tauri/", import.meta.url));
const config = JSON.parse(readFileSync(join(tauri, "tauri.conf.json")));
const name = "Orion-Studio_" + config.version + "_aarch64-notarized.dmg";
const digest = path => createHash("sha256").update(readFileSync(path)).digest("hex");
const requireValue = (ok, message) => { if (!ok) throw new Error(message); };

function run(tool, ...args) {
  const result = spawnSync(tool, args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  if (result.error) throw result.error;
  requireValue(result.status === 0, [tool + " failed", result.stderr, result.stdout].join("\n").trim());
  return result.stdout.trim();
}

export function signingIdentity(list, team) {
  requireValue(/^[A-Z0-9]{10}$/.test(team ?? ""), "Supply --team with your 10-character Apple team ID.");
  const matches = [...list.matchAll(/^\s*\d+\) ([0-9A-F]{40}) "Developer ID Application: .* \(([A-Z0-9]{10})\)"\s*$/gm)]
    .filter(match => match[2] === team);
  requireValue(matches.length === 1, "Expected one valid Developer ID Application identity with its private key for this team. Found " + matches.length + ".");
  return matches[0][1];
}

export function requireAccepted(receipt, id) {
  requireValue(receipt.id === id && receipt.status === "Accepted",
    "Apple did not accept submission " + id + " (" + receipt.status + "). Check the notarytool log.");
}

function withImage(image, writable, visit) {
  const mount = mkdtempSync(join(realpathSync(tmpdir()), "studio-mount-"));
  let mounted = false;
  try {
    run("hdiutil", "attach", "-nobrowse", writable ? "-readwrite" : "-readonly", "-mountpoint", mount, image);
    mounted = true;
    const app = join(mount, "Orion Studio.app");
    requireValue(lstatSync(app).isDirectory() && readlinkSync(join(mount, "Applications")) === "/Applications",
      "Unexpected Studio disk layout.");
    visit(app);
  } finally {
    if (mounted) run("hdiutil", "detach", mount);
    // Never recursively remove a mount point, even after a successful detach.
    if (existsSync(mount)) run("rmdir", mount);
  }
}

function verifyApp(app) {
  run("codesign", "--verify", "--deep", "--strict", app);
  const plist = join(app, "Contents/Info.plist");
  for (const [key, expected] of Object.entries({
    CFBundleIdentifier: config.identifier, CFBundleExecutable: "orion-terminal",
    CFBundleVersion: config.bundle.macOS.bundleVersion, CFBundleShortVersionString: config.version.split("-")[0],
  })) {
    requireValue(run("plutil", "-extract", key, "raw", plist) === expected, "Unexpected " + key);
  }
  const binary = join(app, "Contents/MacOS/orion-terminal");
  requireValue(realpathSync(binary) === binary && lstatSync(binary).isFile(), "Expected a regular executable inside Studio.");
  requireValue(run("lipo", "-archs", binary) === "arm64", "Expected an Apple Silicon build.");
  requireValue(!run("find", app, "-type", "f", "(", "-perm", "+111", "-o", "-name", "*.dylib", ")", "!", "-path", binary),
    "Review nested code and sign it inside out before signing this bundle.");
}

function verifyID(path, team) {
  const requirement = 'anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = "' + team + '"';
  run("codesign", "--verify", "--strict", "-R=" + requirement, path);
}

function packageImage(source, hash, target, identity, team) {
  const scratch = mkdtempSync(join(realpathSync(tmpdir()), "studio-sign-"));
  try {
    const input = join(scratch, "source.dmg");
    const writable = join(scratch, "working.dmg");
    copyFileSync(source, input);
    requireValue(digest(input) === hash, "Input SHA-256 mismatch. Stopping before mounting or signing.");
    run("hdiutil", "verify", input);
    // Convert a copy so the Finder layout, volume icon and Applications link survive.
    run("hdiutil", "convert", input, "-format", "UDRW", "-o", writable);
    withImage(writable, true, app => {
      verifyApp(app);
      // The image may have less space free than codesign needs to rewrite the executable.
      const stagedApp = join(scratch, "Orion Studio.app");
      run("ditto", app, stagedApp);
      verifyApp(stagedApp);
      if (identity) {
        run("codesign", "--force", "--sign", identity, "--options", "runtime", "--timestamp",
          "--entitlements", join(tauri, "DeveloperID.entitlements"), stagedApp);
        verifyID(stagedApp, team);
      }
      // Reuse the space occupied by the executable on the disposable working image.
      rmSync(join(app, "Contents/MacOS/orion-terminal"));
      run("ditto", stagedApp, app);
      verifyApp(app);
      if (identity) verifyID(app, team);
    });
    run("hdiutil", "convert", writable, "-format", "UDZO", "-o", target);
    if (identity) {
      run("codesign", "--sign", identity, "--timestamp", "--identifier", config.identifier + ".dmg", target);
      verifyID(target, team);
    }
    run("hdiutil", "verify", target);
    withImage(target, false, app => {
      verifyApp(app);
      if (identity) verifyID(app, team);
    });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function finish(dir, team, profile) {
  requireValue(/^[A-Z0-9]{10}$/.test(team ?? ""), "Invalid Apple team ID.");
  const pending = join(dir, "submitted.dmg");
  const output = join(dir, name);
  const { id, sha256, teamID } = JSON.parse(readFileSync(join(dir, "submission.json")));
  requireValue(teamID === team && digest(pending) === sha256, "Submission changed or wrong team.");
  verifyID(pending, team);
  const wait = run("xcrun", "notarytool", "wait", id, "-p", profile, "--timeout", "15m", "-f", "json");
  requireAccepted(JSON.parse(wait), id);
  // Staple a separate copy so a retry always starts from the original submission.
  const staging = mkdtempSync(join(dir, ".verify-"));
  const image = join(staging, name);
  try {
    copyFileSync(pending, image);
    run("xcrun", "stapler", "staple", image);
    run("xcrun", "stapler", "validate", image);
    run("hdiutil", "verify", image);
    verifyID(image, team);
    run("spctl", "--assess", "--type", "open", "--context", "context:primary-signature", image);
    withImage(image, false, app => {
      verifyApp(app);
      verifyID(app, team);
      run("spctl", "--assess", "--type", "execute", app);
    });
    requireValue(!existsSync(output) && !existsSync(output + ".sha256"), "Final files already exist.");
    renameSync(image, output);
    writeFileSync(output + ".sha256", digest(output) + "  " + basename(output) + "\n", { flag: "wx" });
    console.log("Verified notarized release:", output);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

function main() {
  const { values: opt, positionals } = parseArgs({ allowPositionals: true, options: {
    check: { type: "boolean" }, resume: { type: "boolean" }, team: { type: "string" },
    profile: { type: "string", default: "orion-studio" }, out: { type: "string" },
  } });
  const [source, hash] = positionals;
  const { team, profile } = opt;
  requireValue(process.platform === "darwin", "Run on macOS with Xcode command-line tools.");
  if (opt.resume) {
    requireValue(opt.out && team && !opt.check && !positionals.length, "Resume with --team TEAM --out DIR --resume");
    return finish(resolve(opt.out), team, profile);
  }
  requireValue(positionals.length === 2 && /^[0-9a-f]{64}$/.test(hash), "Supply a DMG path and its trusted lowercase SHA-256.");
  if (opt.check) {
    const dir = mkdtempSync(join(tmpdir(), "studio-check-"));
    try {
      packageImage(source, hash, join(dir, "check.dmg"));
      console.log("Input and repackaged DMG verified. No signing or upload performed.");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    return;
  }
  requireValue(opt.out && !existsSync(opt.out), "Choose a new --out directory.");
  const identity = signingIdentity(run("security", "find-identity", "-v", "-p", "codesigning"), team);
  run("xcrun", "notarytool", "history", "-p", profile, "-f", "json");
  const dir = resolve(opt.out);
  mkdirSync(dir, { mode: 0o700 });
  const pending = join(dir, "submitted.dmg");
  packageImage(source, hash, pending, identity, team);
  const { id } = JSON.parse(run("xcrun", "notarytool", "submit", pending, "--no-wait", "-p", profile, "-f", "json"));
  requireValue(/^[0-9a-f-]{36}$/i.test(id), "Missing Apple submission ID.");
  writeFileSync(join(dir, "submission.json"), JSON.stringify({ id, sha256: digest(pending), teamID: team }), { flag: "wx" });
  console.log("Submitted", id, "to Apple. Resume with --resume --team", team, "--out", dir);
  finish(dir, team, profile);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
