import { WindowControls } from "@/shell/WindowControls";
import { useShell } from "@/shell/store/useShell";

export function BrowserWindowControls() {
  const window = useShell(state => state.windows.find(window => window.app === "browser"));
  if (!window) return null;

  return <WindowControls window={window} windowLabel="browser window"
    onClose={() => useShell.getState().closeWindow(window.id)} />;
}
