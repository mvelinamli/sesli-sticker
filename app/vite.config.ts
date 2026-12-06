import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // GitHub Pages gibi alt dizinlerde de çalışsın
  optimizeDeps: { exclude: ["@ffmpeg/ffmpeg", "@ffmpeg/util"] },
});
