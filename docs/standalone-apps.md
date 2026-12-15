# Standalone apps

[Orion](#orion) · [Archives 47](#archives-47) · [XDesign](#xdesign) · [EMP](#emp)

Orion, Archives 47 and XDesign can each run in a separate Mac app. To keep a brief open alongside your code or move between editors with Spotlight, [build Orion Studio](../README.md#build-the-beta). EMP is a separate companion for coding agents.

![An Archives 47 project brief and the same project's code side by side in Studio](assets/studio-workspace.webp)

## Before you start

For the three Studio apps, use an Apple Silicon Mac with Xcode Command Line Tools, Node.js 22.13 or newer, npm and stable Rust. Check the [macOS prerequisites for Tauri](https://tauri.app/start/prerequisites/). Each recipe starts in a fresh directory. Run the web build once to generate the frontend and license files before starting the native development app. Stop the development server before packaging.

These instructions use the development sources for each app. The Studio 0.2.0 Beta 2 tag covers the integrated desktop. There are no standalone installers attached to that tag.

## Orion

Open a folder, edit code, run a terminal and inspect a Git diff in one window.

[Website](https://orion.orionterminal.app/) · [Editor source](../src/standalone/orion) · [Mac configuration](../src-tauri/tauri.orion.conf.json)

```sh
git clone --branch main --single-branch https://github.com/chakra3301/OrionTerminal.git orion-editor
cd orion-editor
npm ci
npm run orion:build-web
npm run orion:dev
```

Run `npm run orion:app` for the macOS app bundle.

## Archives 47

Keep a journal, link notes and collect references on mood boards. The standalone app has its own branch. The [integrated editor](../src/apps/archives) lives on main.

[Website](https://archives.orionterminal.app/) · [Standalone source and scripts](https://github.com/chakra3301/OrionTerminal/tree/alpha/archives-app)

```sh
git clone --branch alpha/archives-app --single-branch https://github.com/chakra3301/OrionTerminal.git archives-47
cd archives-47
npm ci
npm run archives:build-web
npm run archives:dev
```

Run `npm run archives:build` to package the desktop app.

## XDesign

Draw vector artwork, edit layered images and experiment with motion on the canvas. If you already cloned main for Orion, reuse that directory and start with the XDesign web build.

[Website](https://xdesign.orionterminal.app/) · [Canvas source](../src/standalone/xdesign) · [Mac configuration](../src-tauri/tauri.xdesign.conf.json)

```sh
git clone --branch main --single-branch https://github.com/chakra3301/OrionTerminal.git xdesign
cd xdesign
npm ci
npm run xdesign:build-web
npm run xdesign:dev
```

Run `npm run xdesign:build` to package the desktop app.

## EMP

Organize coding agents, schedule work and take over a running terminal. EMP has its own repository, development server and local daemon. It requires Node.js 22 or newer, npm, Rust 1.95 or newer and Xcode Command Line Tools on macOS.

[Website](https://emp.orionterminal.app/) · [Source and daemon setup](https://github.com/chakra3301/emp#development)

```sh
git clone https://github.com/chakra3301/emp.git
cd emp
npm ci
npm run dev
```

Open [the demo workspace](http://127.0.0.1:5174/?mock) to try the interface with sample data and no daemon connection. Follow the EMP guide before connecting a real workspace.

---

[Back to Orion Studio](../README.md) · [Documentation](README.md) · [Plugin SDK](https://github.com/chakra3301/OrionStudio-SDK)
