import { getVersion } from "@tauri-apps/api/app";
import { Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { installBuiltinCommands } from "@/commands/builtins";
import { registry } from "@/commands/registry";
import { confirmAction } from "@/components/ConfirmModal";
import { log } from "@/lib/log";
import { BUILTIN_APP_PLUGIN_IDS } from "@/plugins/builtinApps";
import { useShell } from "@/shell/store/useShell";
import { usePluginManager } from "@/store/pluginManagerStore";
import { useProjectStore } from "@/store/projectStore";
import { useSettingsStore } from "@/store/settingsStore";
import { useTabsStore } from "@/store/tabsStore";

const OWNER = BUILTIN_APP_PLUGIN_IDS.orion;
const SHARED_COMMANDS = new Set([
  "palette.open", "palette.openCommands", "recovery.review",
  "view.explorer", "view.sourceControl", "dev.openDevtools",
]);

export function installEditorCommands() {
  installBuiltinCommands();
  usePluginManager.getState().hydrate({
    version: 1,
    disabled: Object.values(BUILTIN_APP_PLUGIN_IDS).filter((id) => id !== OWNER),
  });
  for (const command of registry.list()) {
    if ((registry.ownerOf(command.id) !== OWNER || command.id === "app.openOrion") && !SHARED_COMMANDS.has(command.id)) {
      registry.unregister(command.id);
    }
  }
  registry.register({
    id: "settings.open",
    label: "Settings…",
    hotkey: "mod+,",
    group: "View",
    run: () => useSettingsStore.getState().show(),
  });
  registry.register({
    id: "project.goHome",
    label: "Go to Start",
    group: "File",
    keywords: ["close", "folder", "project", "home", "recent"],
    when: () => useProjectStore.getState().active !== null,
    run: async () => {
      const dirty = Object.values(useTabsStore.getState().fileBuffers)
        .some((buffer) => buffer.loaded && buffer.contents !== buffer.original);
      if (dirty && !await confirmAction({
        title: "Close project?",
        body: "Save your open files to keep your changes.",
        confirmLabel: "Close without saving",
        danger: true,
      })) return;
      await useProjectStore.getState().goHome();
    },
  });
  // Shared editor commands and agent actions use the active app to route work.
  useShell.getState().openApp("orion");
}

async function runCommand(id: string) {
  const command = registry.get(id);
  if (!command || (command.when && !command.when()) || document.querySelector("dialog[open]")) return;
  await registry.run(id);
}

async function commandMenuItem(id: string, accelerator?: string) {
  const command = registry.get(id);
  if (!command) throw new Error(`Missing Orion menu command ${id}`);
  return MenuItem.new({ id, text: command.label, accelerator, action: () => {
    void runCommand(id).catch((error) => log.warn(`Could not run ${id}`, error));
  } });
}

export async function installNativeMenu() {
  const menu = await Menu.new({ items: await Promise.all([
    Submenu.new({ text: "Orion", items: await Promise.all([
      PredefinedMenuItem.new({ item: { About: { name: "Orion", version: await getVersion(), comments: "An Orion Studio app" } } }),
      commandMenuItem("settings.open", "CmdOrCtrl+,"),
      PredefinedMenuItem.new({ item: "Separator" }),
      PredefinedMenuItem.new({ item: "Hide", text: "Hide Orion" }),
      PredefinedMenuItem.new({ item: "HideOthers" }),
      PredefinedMenuItem.new({ item: "ShowAll" }),
      PredefinedMenuItem.new({ item: "Separator" }),
      PredefinedMenuItem.new({ item: "Quit", text: "Quit Orion" }),
    ]) }),
    Submenu.new({ text: "File", items: await Promise.all([
      commandMenuItem("file.openProject", "CmdOrCtrl+O"),
      commandMenuItem("project.switch"),
      commandMenuItem("project.goHome"),
      commandMenuItem("file.openFile"),
      PredefinedMenuItem.new({ item: "Separator" }),
      commandMenuItem("file.save"),
      commandMenuItem("file.saveAll"),
      commandMenuItem("file.closeTab"),
    ]) }),
    Submenu.new({ text: "Edit", items: await Promise.all(
      (["Undo", "Redo", "Separator", "Cut", "Copy", "Paste", "SelectAll"] as const)
        .map((item) => PredefinedMenuItem.new({ item })),
    ) }),
    Submenu.new({ text: "View", items: await Promise.all(
      ["palette.open", "view.explorer", "view.sourceControl", "search.inFiles", "view.splitEditor", "panel.toggleRightRail", "view.openPreview", "view.problems", "view.resetLayout"]
        .map((id) => commandMenuItem(id)),
    ) }),
    Submenu.new({ text: "Terminal", items: await Promise.all(
      ["view.openTerminal", "terminal.toggle", "terminal.clear"].map((id) => commandMenuItem(id)),
    ) }),
    Submenu.new({ text: "Window", items: await Promise.all([
      PredefinedMenuItem.new({ item: "Minimize" }),
      PredefinedMenuItem.new({ item: "Maximize" }),
      PredefinedMenuItem.new({ item: "Fullscreen" }),
      MenuItem.new({ text: "Close Window", action: () => {
        void getCurrentWindow().close().catch((error) => log.warn("Could not close the Orion window", error));
      } }),
    ]) }),
  ]) });
  await menu.setAsAppMenu();
}
