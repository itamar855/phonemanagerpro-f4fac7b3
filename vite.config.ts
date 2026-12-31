import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: false,
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff2}"],
        // /w/<slug> é o link rastreável de anúncio (a Vercel repassa para a função): o app instalado não pode responder no lugar dela
        navigateFallbackDenylist: [/^\/~oauth/, /^\/w\//],
        // avisos do CRM no celular (push + toque abre a conversa)
        importScripts: ["crm-push-sw.js"],
      },
    }),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            // Gerador de PDF e o que ele puxa: sem chunk forçado, só é baixado por quem abre uma tela que gera PDF
            if (/node_modules\/(jspdf|html2canvas|canvg|dompurify|fflate|fast-png|iobuffer|pako|rgbcolor|stackblur-canvas|svg-pathdata|raf)\//.test(id)) {
              return undefined;
            }
            if (id.includes("lucide-react")) {
              return "vendor-lucide";
            }
            if (id.includes("recharts")) {
              return "vendor-recharts";
            }
            if (id.includes("@supabase")) {
              return "vendor-supabase";
            }
            // Arrastar-e-soltar só é usado no funil do CRM: fica num chunk próprio,
            // baixado junto com o funil e não no vendor global.
            if (id.includes("@dnd-kit")) {
              return "vendor-dndkit";
            }
            return "vendor";
          }
        },
      },
    },
  },
}));
