import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/tg-api": {
        target: "https://tg-ad-manager-api.huaaplus.workers.dev",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/tg-api/, ""),
      },
    },
  },
});
