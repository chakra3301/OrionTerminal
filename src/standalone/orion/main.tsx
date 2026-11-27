import "@/lib/monacoRuntime";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "@/app/ErrorBoundary";
import { installPageMenuGuard } from "@/lib/pageMenuGuard";
import { installPanelDragGuard } from "@/lib/panelDragGuard";
import { StandaloneOrion } from "./StandaloneOrion";

import "@fontsource/jetbrains-mono/300.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";
import "@/styles/tokens.css";
import "@/styles/themes.css";
import "@/styles.css";
import "./standalone.css";

const root = document.getElementById("root");
if (!root) throw new Error("Orion root is missing");

if (window.top === window.self) {
  installPanelDragGuard();
  installPageMenuGuard();
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary label="Orion">
        <StandaloneOrion />
      </ErrorBoundary>
    </StrictMode>,
  );
} else {
  root.textContent = "Orion can only run in its own window.";
}
