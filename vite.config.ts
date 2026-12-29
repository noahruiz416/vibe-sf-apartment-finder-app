import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";
import { apiPort } from "./server/port.ts";

export default defineConfig(({ mode }) => {
  const port = apiPort(loadEnv(mode, process.cwd(), "VIBE_PORT").VIBE_PORT);
  return {
    plugins: [react()],
    build: { target: "safari16" }, // the oldest iOS the iPhone app supports
    server: { proxy: { "/api": `http://127.0.0.1:${port}` } },
    test: { environment: "jsdom", testTimeout: 10_000 },
  };
});
