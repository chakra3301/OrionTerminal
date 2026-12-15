# Sign and notarize Orion Studio for direct download

The [tag workflow](../../.github/workflows/release.yml) builds the ad hoc Apple Silicon DMG and its checksums. A release maintainer runs the [signing script](../../scripts/notarize-macos.mjs) on a Mac to produce a separate notarized download. The script never changes an existing GitHub release or uploads credentials to CI.

## Set up the release Mac

Use Node 22.13 or newer and an Xcode installation that supplies `notarytool` and `stapler`. Install the team's [Developer ID Application certificate](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/) with its matching private key in Keychain. Check with `security find-identity -v -p codesigning`. The script requires exactly one valid Developer ID Application identity for the specified team.

Save credentials once using one of the following commands. Replace the example identifiers with the values for that same team. The first command prompts privately for an app-specific password. The second uses an App Store Connect team key.

```sh
xcrun notarytool store-credentials orion-studio --apple-id "$APPLE_ID" --team-id "$TEAM_ID"
# Or use the team API key
xcrun notarytool store-credentials orion-studio --key "$KEY_FILE" --key-id "$KEY_ID" --issuer "$ISSUER_ID"
```

Keep keys outside the checkout. Do not put passwords in commands, shell history, logs or repository secrets. Use `--profile NAME` with the release commands if you chose another Keychain profile.

## Check and sign a release

Use the checkout matching the intended Studio version. Set `INPUT` to the path of the reviewed DMG, `SHA256` to its trusted SHA-256 digest, `TEAM_ID` to the signing team and `OUTPUT` to a new directory outside the checkout.

```sh
npm run release:mac -- --check "$INPUT" "$SHA256"
npm run release:mac -- --team "$TEAM_ID" --out "$OUTPUT" "$INPUT" "$SHA256"
```

The check rehearses the disk conversion using a temporary copy. It checks the original hash, disk integrity, Finder layout, bundle ID, versions, executable, architecture and signature. It does not require credentials or contact the notary service.

The source image may have too little free space for `codesign` to rewrite the executable. Both modes copy the app into a temporary directory on the release Mac, then put it back on the working image and verify it again. Only the signing pass replaces the signature.

The signing pass uses Hardened Runtime, a secure timestamp and the [audio input entitlement](../../src-tauri/DeveloperID.entitlements) for Rosie dictation. The current app has a single executable. Review and sign any new helpers or frameworks before extending the script to support them. Following [Apple’s packaging guidance](https://developer.apple.com/documentation/xcode/packaging-mac-software-for-distribution), the script signs the app and the disk image, then submits the outer DMG once.

## Resume and publish

If the wait times out, reuse the submission and the same output directory. Apple continues processing in the background.

```sh
npm run release:mac -- --resume --team "$TEAM_ID" --out "$OUTPUT"
```

For a rejected submission, use the ID from `submission.json` with `xcrun notarytool log "$ID" -p orion-studio`. Resolve the reported errors before creating a new submission.

Only publish the versioned `-notarized.dmg` and its matching `.sha256` file. The script creates these after Apple accepts the submission, the ticket is stapled and validated, and Gatekeeper accepts the DMG and its app. Keep `submitted.dmg` and `submission.json` private for retries. Check the downloaded hash, test installation on a separate Mac when available, then update the install guide, release notes and website to link to the verified asset.
