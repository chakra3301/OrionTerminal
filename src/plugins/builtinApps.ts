import { developmentDaw } from "./developmentApps";
import { lazy } from "react";
import { Archive, Atom, AudioLines, Code2, Palette } from "lucide-react";
import { BrowserIcon } from "@/apps/browser/BrowserIcon";
import { registry, type Command } from "@/commands/registry";
import { useShell } from "@/shell/store/useShell";
import { appRegistry, type AppDescriptor } from "@/plugins/appRegistry";
import { internalPluginHost } from "@/plugins/host";
import type { InternalPlugin } from "@/plugins/contracts";
import { registerArchivesContributions } from "@/apps/archives/pluginContributions";
import { registerXDesignContributions } from "@/apps/xdesign/pluginContributions";
import { ensureOrionTheme } from "@/apps/orion/monacoTheme";
import { registerOrionContributions } from "@/apps/orion/pluginContributions";

export const BUILTIN_APP_PLUGIN_IDS = {
  archives: "@orion/archives",
  orion: "@orion/editor",
  xdesign: "@orion/xdesign",
  incubator: "@orion/incubator",
  browser: "@orion/browser",
  ...(developmentDaw ? { daw: "@orion/daw" } : {}),
} as const;

export const BUILTIN_APP_DESCRIPTORS: readonly AppDescriptor[] = [
  {
    id: "browser",
    name: "Orion Browser",
    order: 35,
    renderer: {
      kind: "trusted-react",
      component: lazy(() => import("@/apps/browser/BrowserApp").then(module => ({ default: module.BrowserApp }))),
    },
    window: { title: "ORION BROWSER", subtitle: "", defaultSize: { w: 1200, h: 760 } },
    dock: { Icon: BrowserIcon, background: "var(--bg-2)", glow: "none", foreground: "var(--t-primary)" },
    spotlight: { description: "browse the web with Rosie" },
    accent: "var(--ui-accent)",
    menuNames: ["File", "Edit", "View", "Window"],
    openCommand: { id: "app.openBrowser", label: "Open Orion Browser", keywords: ["browser", "web", "rosie", "tabs"] },
  },
  ...(developmentDaw ? [{
    id: "daw",
    name: "Orion DAW",
    order: 32,
    renderer: {
      kind: "trusted-react",
      component: lazy(() => import("@/apps/daw/DawApp").then(module => ({ default: module.DawApp }))),
    },
    window: { title: "ORION DAW", subtitle: "", defaultSize: { w: 1490, h: 930 } },
    dock: { Icon: AudioLines, background: "var(--bg-2)", glow: "none", foreground: "var(--t-primary)" },
    spotlight: { description: "Make music with patterns, piano roll, samples, playlist and mixer" },
    accent: "var(--neon-yellow)",
    menuNames: ["File", "Edit", "View", "Window"],
    openCommand: {
      id: "app.openDAW",
      label: "Open Orion DAW",
      keywords: ["daw", "fl studio", "flp", "beats", "audio", "music", "sequencer", "midi", "piano roll", "mixer"],
    },
  } satisfies AppDescriptor] : []),
  {
    id: "incubator",
    name: "Incubator",
    order: 60,
    renderer: {
      kind: "trusted-react",
      component: lazy(() => import("@/apps/incubator/IncubatorApp").then((module) => ({ default: module.IncubatorApp }))),
    },
    window: { title: "INCUBATOR", subtitle: "bring something in", defaultSize: { w: 1020, h: 780 } },
    dock: {
      Icon: Atom,
      background: "linear-gradient(135deg, rgba(177,76,255,0.4), rgba(177,76,255,0.05))",
      glow: "0 0 14px -2px rgba(177,76,255,0.4)",
      foreground: "#180825",
    },
    spotlight: { description: "bring repositories and skills into Orion Studio" },
    accent: "var(--neon-violet)",
    menuNames: ["File", "Edit", "View", "Window"],
    openCommand: { id: "app.openIncubator", label: "Open Incubator", keywords: ["incubator", "intake", "import", "repository", "skills", "plugins"] },
  },
  {
    id: "archives",
    name: "Archives 47",
    order: 10,
    renderer: {
      kind: "trusted-react",
      component: lazy(() =>
        import("@/apps/archives/ArchivesApp").then((module) => ({ default: module.ArchivesApp })),
      ),
    },
    window: {
      title: "ARCHIVES 47",
      subtitle: "today",
      defaultSize: { w: 1080, h: 720 },
    },
    dock: {
      Icon: Archive,
      background: "linear-gradient(135deg, rgba(57,255,136,0.4), rgba(57,255,136,0.05))",
      glow: "0 0 14px -2px rgba(57,255,136,0.4)",
      foreground: "#001008",
    },
    spotlight: { description: "personal knowledge base" },
    accent: "var(--neon-green)",
    menuNames: ["File", "Edit", "View", "Insert", "Format"],
    openCommand: {
      id: "app.openArchives",
      label: "Open Archives 47",
      hotkey: "mod+1",
      keywords: ["archive", "notes", "journal"],
    },
  },
  {
    id: "orion",
    name: "Orion",
    order: 20,
    renderer: {
      kind: "trusted-react",
      component: lazy(async () => {
        const [module] = await Promise.all([import("@/apps/orion/OrionApp"), ensureOrionTheme()]);
        return { default: module.OrionApp };
      }),
    },
    window: {
      title: "ORION",
      subtitle: "orix47",
      defaultSize: { w: 1280, h: 800 },
    },
    dock: {
      Icon: Code2,
      background: "linear-gradient(135deg, rgba(0,224,255,0.45), rgba(0,224,255,0.05))",
      glow: "0 0 14px -2px rgba(0,224,255,0.5)",
      foreground: "#011018",
    },
    spotlight: { description: "code editor" },
    accent: "var(--neon-cyan)",
    menuNames: ["File", "Edit", "Selection", "View", "Run", "Terminal"],
    openCommand: {
      id: "app.openOrion",
      label: "Open Orion (code editor)",
      hotkey: "mod+2",
      keywords: ["editor", "code", "ide"],
    },
  },
  {
    id: "xdesign",
    name: "XDesign",
    order: 30,
    renderer: {
      kind: "trusted-react",
      component: lazy(() =>
        import("@/apps/xdesign/XDesignApp").then((module) => ({ default: module.XDesignApp })),
      ),
    },
    window: {
      title: "XDESIGN",
      subtitle: "studio",
      defaultSize: { w: 1180, h: 760 },
    },
    dock: {
      Icon: Palette,
      background: "linear-gradient(135deg, rgba(255,62,165,0.4), rgba(255,62,165,0.05))",
      glow: "0 0 14px -2px rgba(255,62,165,0.4)",
      foreground: "#1b0613",
    },
    spotlight: { description: "design studio" },
    accent: "var(--neon-magenta)",
    menuNames: ["File", "Edit", "Object", "Type", "Effect", "View"],
    openCommand: {
      id: "app.openXDesign",
      label: "Open XDesign",
      hotkey: "mod+3",
      keywords: ["design", "canvas", "figma"],
    },
  },
];

export type BuiltinAppPluginInfo = {
  pluginId: string;
  appId: keyof typeof BUILTIN_APP_PLUGIN_IDS;
  version: string;
  description: string;
  capabilities: readonly string[];
  disableable: boolean;
};

export const BUILTIN_APP_PLUGIN_CATALOG: readonly BuiltinAppPluginInfo[] = [
  {
    pluginId: BUILTIN_APP_PLUGIN_IDS.browser,
    appId: "browser",
    version: "1.0.0",
    description: "Native web tabs with a separate workspace for Rosie and explicit tab sharing.",
    capabilities: ["Browsing", "Rosie tab sharing"],
    disableable: true,
  },
  ...(developmentDaw ? [{
    pluginId: "@orion/daw",
    appId: "daw",
    version: "0.1.0",
    description: "Sequence beats and melodies, arrange clips, mix effects and export your music.",
    capabilities: ["Audio", "Sequencing", "MIDI", "FLP import"],
    disableable: true,
  } satisfies BuiltinAppPluginInfo] : []),
  {
    pluginId: BUILTIN_APP_PLUGIN_IDS.incubator,
    appId: "incubator",
    version: "1.0.0",
    description: "A home for what you bring into Orion Studio. Inspect repositories and stage skills for review; no automatic execution or installation.",
    capabilities: ["Intake", "Repository inspection", "Skill staging"],
    disableable: true,
  },
  {
    pluginId: BUILTIN_APP_PLUGIN_IDS.archives,
    appId: "archives",
    version: "1.0.0",
    description: "Notes, journals, media, knowledge graph, databases, and research tools.",
    capabilities: ["Knowledge", "Search", "AI context"],
    disableable: true,
  },
  {
    pluginId: BUILTIN_APP_PLUGIN_IDS.orion,
    appId: "orion",
    version: "1.0.0",
    description: "Code editing, project navigation, terminal, Git, LSP, and AI-assisted changes.",
    capabilities: ["Workspace", "Terminal", "AI editing"],
    disableable: true,
  },
  {
    pluginId: BUILTIN_APP_PLUGIN_IDS.xdesign,
    appId: "xdesign",
    version: "1.0.0",
    description: "Design canvas, webpages, decks, motion FX, and images.",
    capabilities: ["Design", "Media", "Generation"],
    disableable: true,
  },
];

export function builtinAppDescriptor(appId: string): AppDescriptor | undefined {
  return BUILTIN_APP_DESCRIPTORS.find((descriptor) => descriptor.id === appId);
}

function pluginFor(descriptor: AppDescriptor): InternalPlugin {
  const pluginId = BUILTIN_APP_PLUGIN_IDS[descriptor.id as keyof typeof BUILTIN_APP_PLUGIN_IDS];
  if (!pluginId) throw new Error(`Missing built-in plugin for ${descriptor.id}`);
  return {
    id: pluginId,
    activate: ({ pluginId: ownerId, subscriptions }) => {
      subscriptions.add(appRegistry.register(ownerId, descriptor));
      const command: Command = {
        ...descriptor.openCommand,
        group: "View",
        run: () => {
          useShell.getState().openApp(descriptor.id);
        },
      };
      subscriptions.add(registry.register(command, ownerId));
      if (descriptor.id === "archives") {
        registerArchivesContributions(ownerId, subscriptions);
      } else if (descriptor.id === "orion") {
        registerOrionContributions(ownerId, subscriptions);
      } else if (descriptor.id === "xdesign") {
        registerXDesignContributions(ownerId, subscriptions);
      }
    },
  };
}

export function ensureBuiltinAppPlugins(): void {
  for (const descriptor of BUILTIN_APP_DESCRIPTORS) {
    const plugin = pluginFor(descriptor);
    if (!internalPluginHost.isActive(plugin.id)) internalPluginHost.activate(plugin);
  }
}

export function deactivateBuiltinAppPlugin(pluginId: string): readonly unknown[] {
  return internalPluginHost.deactivate(pluginId);
}

export function activateBuiltinAppPlugin(appId: keyof typeof BUILTIN_APP_PLUGIN_IDS): void {
  const descriptor = BUILTIN_APP_DESCRIPTORS.find((app) => app.id === appId);
  if (!descriptor) throw new Error(`unknown built-in app: ${appId}`);
  const plugin = pluginFor(descriptor);
  if (!internalPluginHost.isActive(plugin.id)) internalPluginHost.activate(plugin);
}

export function syncBuiltinAppPlugins(disabledPluginIds: ReadonlySet<string>): readonly unknown[] {
  const failures: unknown[] = [];
  for (const info of BUILTIN_APP_PLUGIN_CATALOG) {
    const shouldBeActive = !disabledPluginIds.has(info.pluginId);
    const active = internalPluginHost.isActive(info.pluginId);
    if (shouldBeActive && !active) {
      activateBuiltinAppPlugin(info.appId);
    } else if (!shouldBeActive && active) {
      failures.push(...deactivateBuiltinAppPlugin(info.pluginId));
    }
  }
  return failures;
}
