import "@/lib/monacoRuntime";
import React from "react";
import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "@/app/ErrorBoundary";
import { installPageMenuGuard } from "@/lib/pageMenuGuard";
import { installPanelDragGuard } from "@/lib/panelDragGuard";
import { StandaloneApp } from "./StandaloneApp";

import "@fontsource/space-grotesk/400.css";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/600.css";
import "@fontsource/space-grotesk/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";
import "@/styles/tokens.css";
import "@/styles/themes.css";
import "@/styles.css";
import "./standalone.css";

const root = document.getElementById("root");
if (!root) throw new Error("XDesign root element missing");

if (window.top !== window.self) {
  root.textContent = "XDesign runs in its own window.";
} else {
  installPanelDragGuard();
  installPageMenuGuard();
  createRoot(root).render(
    <React.StrictMode>
      <ErrorBoundary label="XDesign">
        <StandaloneApp />
      </ErrorBoundary>
    </React.StrictMode>,
  );
}
