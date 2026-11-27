import { createRoot } from "react-dom/client";
import { EmpClient } from "@emp/client";
import { EmpWorkspace, type EmpHost } from "@emp/ui";
import { openEmpTransport, type LocalServiceApi } from "./transport";
import { empTheme } from "./theme";
import "./plugin.css";

type Appearance = Parameters<typeof empTheme>[0];
type OrionApi = {
  localService: LocalServiceApi;
  notifications: { show(title: string, body?: string): Promise<unknown> };
  storage: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<unknown> };
  appearance: { get(): Appearance; subscribe(callback: (appearance: Appearance) => void): () => void };
};
const orion = (window as unknown as { orion?: OrionApi }).orion;
const mount = document.getElementById("emp")!;
if (!orion?.localService) {
  mount.textContent = "Open EMP inside Orion Studio. This package requires the local service bridge.";
} else {
  const host: EmpHost = {
    kind: "orion-plugin",
    notify: (title, body) => { void orion.notifications.show(title, body).catch(() => {}); },
    prefs: { get: key => orion.storage.get(key), set: async (key, value) => { await orion.storage.set(key, value); } },
    theme: { get: () => empTheme(orion.appearance.get()), subscribe: callback => orion.appearance.subscribe(value => callback(empTheme(value))) },
  };
  const client = new EmpClient(() => openEmpTransport(orion.localService), {
    // Authentication belongs to the native broker; no daemon credential enters this bundle.
    token: "", client: { kind: "orion-plugin", version: "0.1.0" },
  });
  const root = createRoot(mount);
  root.render(<EmpWorkspace client={client} host={host} />);
  void client.connect().catch(() => {});
  addEventListener("pagehide", () => { root.unmount(); client.dispose(); }, { once: true });
}
