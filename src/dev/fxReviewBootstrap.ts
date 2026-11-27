void import("./FxPreview").catch(error => {
  const root = document.getElementById("root");
  if (root) {
    const message = document.createElement("pre");
    message.style.cssText = "padding:24px;white-space:pre-wrap;color:#ddd;font:13px monospace";
    message.textContent = `FX review could not start: ${String(error)}`;
    root.replaceChildren(message);
  }
});

// Revalidate the isolated FX catalogue after renderer updates.
