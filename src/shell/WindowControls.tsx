import { Maximize2, Minimize2, Minus, X } from "lucide-react";
import { useShell, type WindowState } from "@/shell/store/useShell";

type WindowActions = {
  expanded: boolean;
  minimize: () => void;
  toggleSize?: () => void;
  close: () => void;
};

export function WindowControlButtons({ windowLabel = "window", actions }: {
  windowLabel?: string;
  actions?: WindowActions;
}) {
  const expanded = actions?.expanded ?? false;
  const ToggleIcon = expanded ? Minimize2 : Maximize2;
  const toggleLabel = expanded ? "Restore" : "Expand";
  return (
    <div className="ot-window-controls" role="group" aria-label="Window controls" inert={!actions}>
      <button className="ot-window-control" type="button" title="Minimize" aria-label={`Minimize ${windowLabel}`} onClick={actions?.minimize}>
        <Minus size={14} aria-hidden="true" />
      </button>
      {(!actions || actions.toggleSize) && (
        <button className="ot-window-control" type="button" title={toggleLabel} aria-label={`${toggleLabel} ${windowLabel}`} onClick={actions?.toggleSize}>
          <ToggleIcon size={13} aria-hidden="true" />
        </button>
      )}
      <button className="ot-window-control" type="button" title="Close" aria-label={`Close ${windowLabel}`} onClick={actions?.close}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}

export function WindowControls({ window, windowLabel, onClose, fixedWorkspace = false }: {
  window: WindowState;
  windowLabel?: string;
  onClose?: () => void;
  fixedWorkspace?: boolean;
}) {
  const { id, maximized, fullscreen } = window;
  const minimize = () => {
    const shell = useShell.getState();
    if (fullscreen && !fixedWorkspace) shell.exitFullscreen();
    shell.minimizeWindow(id);
  };

  return (
    <WindowControlButtons windowLabel={windowLabel} actions={{
      expanded: maximized || fullscreen,
      minimize,
      toggleSize: fixedWorkspace ? undefined : () => {
        const shell = useShell.getState();
        if (fullscreen) shell.exitFullscreen();
        else shell.toggleMaximize(id);
      },
      close: onClose ?? minimize,
    }} />
  );
}
