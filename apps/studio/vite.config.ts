import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { offline } from "./offline.ts";

export default defineConfig({
  // Relative, so previews and the github.io address work as well as jamlong.app.
  base: "./",
  plugins: [react(), offline()],
  worker: { format: "es" },
});
