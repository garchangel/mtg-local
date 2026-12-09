import { defineConfig } from "vite";

const api = `http://127.0.0.1:${process.env.PORT ?? 5174}`;

export default defineConfig({
  build: { target: "es2022" },
  server: {
    proxy: {
      "/api": api,
      "/ws": { target: api.replace("http", "ws"), ws: true },
    },
  },
});
