import { useCallback, useSyncExternalStore } from "react";
import type { Editor, Tool } from "@open-pencil/core/editor";

/** The engine publishes tool changes independently of scene mutations.
 * Keep the toolbar and the hit targets correct between choosing and drawing. */
export function useEditorTool(editor: Editor | null) {
  const listen = useCallback((notify: () => void) =>
    editor?.onEditorEvent("tool:changed",notify) ?? (() => {}), [editor]);
  return useSyncExternalStore(listen, () => editor?.state.activeTool ?? "SELECT");
}

export function chooseDesignTool(editor: Editor, tool: Tool) {
  if (editor.state.editingTextId) editor.commitTextEdit();
  if (editor.state.penState && tool !== "PEN") {
    if (editor.state.penState.vertices.length > 1) editor.penCommit(false);
    else editor.penCancel();
  }
  editor.setTool(tool);
}

export function nudgeDelta(key: string, shift: boolean) {
  const amount = shift ? 10 : 1;
  switch (key) {
    case "ArrowLeft": return { dx: -amount, dy: 0 };
    case "ArrowRight": return { dx: amount, dy: 0 };
    case "ArrowUp": return { dx: 0, dy: -amount };
    case "ArrowDown": return { dx: 0, dy: amount };
    default: return null;
  }
}

/** While drawing, remove the pending point instead of deleting artwork
 * that was selected before switching to the pen. */
export function penKey(editor: Editor, key: string) {
  const pen = editor.state.penState;
  if (!pen) return false;
  if (key === "Escape") editor.penCancel();
  else if (key === "Enter") chooseDesignTool(editor, "SELECT");
  else if (key === "Backspace" || key === "Delete") {
    if (pen.vertices.length <= 1) editor.penCancel();
    else {
      pen.vertices.pop();
      const segment = pen.segments.pop();
      pen.dragTangent = segment?.tangentStart ?? null;
      pen.oppositeDragTangent = pen.segments.at(-1)?.tangentEnd ?? null;
      pen.pendingClose = pen.closingToFirst = false;
      editor.requestRepaint();
    }
  } else return false;
  return true;
}

export function escapeDesign(editor: Editor) {
  if (editor.state.penState) editor.penCancel();
  else if (editor.state.activeTool !== "SELECT") editor.setTool("SELECT");
  else if (editor.state.enteredContainerId) editor.exitContainer();
  else editor.clearSelection();
}
