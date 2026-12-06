import { defineConfig } from "vite";

export default defineConfig({
  server: {
    allowedHosts: ["jacks-mac-mini"],
    proxy: {
      "/events": { target: "https://ymsdfootball.com", changeOrigin: true },
      "/loserCounts": { target: "https://ymsdfootball.com", changeOrigin: true },
      "/playerInfo": { target: "https://ymsdfootball.com", changeOrigin: true },
    },
  },
});
