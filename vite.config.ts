import { defineConfig } from "vite";

// The dev API (npm run dev:server) listens on 5176, so the live server on 5174 is never restarted by edits.
const api = `http://127.0.0.1:${process.env.PORT ?? 5176}`;

export default defineConfig({
  build: { target: "es2022" },
  server: {
    // The live server's copy (npm start, ./commander) is rebuilt on every start; it is not dev code.
    watch: { ignored: ["**/.live/**"] },
    proxy: {
      "/api": api,
      "/ws": { target: api.replace("http", "ws"), ws: true },
    },
  },
});
