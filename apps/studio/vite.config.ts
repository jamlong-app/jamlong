import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // Relative, so previews and the github.io address work as well as jamlong.app.
  base: "./",
  plugins: [react()],
  worker: { format: "es" },
});
