import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import "./index.css";

const renderFatalError = (title: string, detail: string) => {
  const root = document.getElementById("root");
  if (!root) {
    return;
  }
  root.innerHTML = `
    <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;padding:24px;font-family:Nunito,system-ui,sans-serif;">
      <div style="max-width:720px;width:100%;border-radius:24px;background:#ffffff;box-shadow:0 20px 50px rgba(15,23,42,.12);padding:24px;">
        <div style="display:inline-flex;align-items:center;border-radius:999px;background:#fee2e2;color:#b91c1c;padding:6px 12px;font-weight:800;font-size:12px;letter-spacing:.08em;text-transform:uppercase;">Renderer Error</div>
        <h1 style="margin:16px 0 8px;font-size:28px;line-height:1.1;color:#0f172a;">${title}</h1>
        <pre style="white-space:pre-wrap;word-break:break-word;margin:0;border-radius:18px;background:#0f172a;color:#e2e8f0;padding:16px;font-size:13px;line-height:1.5;">${detail}</pre>
      </div>
    </div>
  `;
};

window.addEventListener("error", (event) => {
  const detail = event.error instanceof Error ? event.error.stack ?? event.error.message : String(event.message);
  console.error("[standly:renderer:error]", detail);
  renderFatalError("A renderer error blocked the UI.", detail);
});

window.addEventListener("unhandledrejection", (event) => {
  const reason = event.reason instanceof Error ? event.reason.stack ?? event.reason.message : JSON.stringify(event.reason, null, 2);
  console.error("[standly:renderer:unhandledrejection]", reason);
  renderFatalError("An async renderer error blocked the UI.", reason);
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
