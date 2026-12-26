import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  plugins: [svelte(), tailwindcss(), react(), viteSingleFile()],
  base: './',
  build: {
    target: 'es2022',
    assetsInlineLimit: 100_000_000,
    // Single-file output is ~1.3MB; suppress Vite's default 500KB chunk warning.
    chunkSizeWarningLimit: 1_500_000,
    cssCodeSplit: false,
  },
});
