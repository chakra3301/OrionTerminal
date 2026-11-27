# EMP inside Orion Studio

Implemented locally on 2026-11-15, branch `validation/alpha-2026-09-14`.
Changes are uncommitted; the installed owner app has not been replaced.

## Use

Open **Control Panel → Plugins → Add EMP**, review the package, then open
**EMP** from the dock or Spotlight. The package is bundled with Studio; no
repository picker or build tools are needed to install that bundled version.
EMP follows Studio's current typography, sharp controls, colours and light/dark
theme. Its primary actions and send control use the selected accent and contrasting
ink. Reading, navigation, raised and control surfaces follow the chosen tint and
glass opacity live; reduced transparency restores opaque fills. The appearance
bar also offers EMP's Original look.

For an existing installation, choose **Update EMP** on its Plugins card and
review the bundled update. Version 0.1.2 includes the material/accent mapping and
denser dropdown backgrounds; it uses the same grants as 0.1.0. Agent/model/project
pickers, row menus and slash suggestions use the opaque raised theme colour
rather than the transparent workspace fill.

The EMP app's daemon must already be running. Studio connects to its existing
threads, agents, projects, sources, schedules, dev servers and terminals. Closing
the Studio window disconnects its client; daemon-owned work keeps running.
When EMP is unavailable the client reports the connection failure and retries.
Studio does not install, restart or replace the daemon or start AI work on launch.

## Implementation

- `integrations/emp/` supplies the host adapter and manifest. The build reads the
  separate EMP checkout's actual `EmpWorkspace`, client and protocol sources.
  It does not modify or vendor another checkout of that source tree.
- `node scripts/build-emp-plugin.mjs <EMP checkout>` writes
  `resources/emp.orion-plugin/`. Its classic inline HTML is approximately 1.1 MiB,
  below the native 2 MiB entrypoint limit. The package includes revision/hash
  provenance, dependency grants and bundled-font notices.
- The package uses the ordinary opaque plugin sandbox and reviewed installation
  path. Its dock app and `emp.open` command are manifest contributions. Its grants
  are private plugin storage, notifications and **`localService:emp`**.
- That service grant carries EMP's existing authority: agents, local files,
  terminal processes and harness actions. It is described explicitly in the
  install review. It does not narrow EMP to Orion workspace grants.
- The native bridge authenticates over the fixed, user-owned private Unix socket.
  Discovery and credentials stay native. The sandbox receives an opaque channel
  and a sanitized protocol/version greeting, with source/session-bound messages.
  Direct network, Tauri and shell access remain unavailable to package code.
- Requests are bounded to 256 KiB; responses to 32 MiB. Oversized attachments
  should be supplied as local file locations using EMP's existing UI. Writes
  have bounded queues, timeouts and rate limits. Opening is concurrency limited.
- Disable, quarantine, package transitions, removal, shutdown and frame teardown
  close channels. Every request and delivered response checks current grants,
  enabled/quarantine state and package fingerprint. Late opens are also cleaned
  up. The native audit records operation/outcome without RPC contents.

## Validation

- TypeScript and Vite production build passed; isolated Tauri debug build passed.
  Existing vendor deprecation, unused-code and large-chunk warnings remain.
- Forty-two focused frontend tests passed across transport, frame lifetime,
  appearance, document isolation, manifests and package review. Thirty-seven
  native plugin tests passed. Two child-process helper fixtures are ignored as
  standalone tests; their parent crash-recovery tests passed. Five of the passing native tests exercise the new bridge, including
  private authentication, unsafe discovery rejection, limits and revocation.
- Installed through **Add EMP** in `/tmp/Orion Studio Welcome QA.app`, using
  its separate profile. Verified dock launch, `empd ready`, existing agents and
  threads, live transcript delivery, light/dark themes and Original switching.
- A temporary shell printed `ORION_EMP_BRIDGE_OK` through the actual iframe →
  native broker → daemon path. Closing/reopening the Studio app window preserved
  the running shell and replayed its output. The shell was then exited normally
  and its finished test entry closed. No AI prompt was sent for this test.
- Disabling EMP removed its sandbox/window; reenabling restored the dock app and
  a working connection. Existing owner daemon and active chat were not stopped.
  The QA profile's original Liquid theme was restored and EMP left open.
- Appearance follow-up: 63 focused frontend tests passed, followed by 32 targeted
  sandbox/appearance/transport tests after the nested-frame colour-scheme fix
  (these runs overlap). TypeScript, Vite and the isolated native debug build pass.
  Browser checks covered shared primary controls, custom tint/opacity, light mode
  and reduced transparency. Native QA installed 0.1.1 through **Update EMP** and
  verified actual transparent glass, live accent/tint updates without remounting,
  opaque reduced-transparency fills and Original switching. The original yellow
  `#fffc41`, surface tint `#02060c`, 14% glass and transparency-on preference were
  restored; EMP remains open in Orion appearance.

## Remaining boundaries

This is local development integration, not a public release or standalone daemon
installer. Native bridge support currently targets macOS/Unix. Windows named-pipe
transport, release signing/packaging and long-running load/battery acceptance are
separate work. EMP's optional host actions for external links and clipboard
buttons are not exposed by this adapter; ordinary text selection/copy and paste
remain available. File/attachment payloads remain subject to the stated limit.
Shared Archives reconciliation is still open on the alpha checklist.
