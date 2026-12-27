import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./tokens.css";
import "./style.css";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");

// Keeps the app for when there is no network. Not while developing, where it
// would show old files.
if (import.meta.env.PROD) {
  navigator.serviceWorker?.register("./sw.js").catch((error) => {
    console.warn("Jamlong will not open without a network:", error);
  });
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
