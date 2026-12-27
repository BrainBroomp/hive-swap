import { defineConfig, loadEnv } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  return {
    plugins: [svelte(), tailwindcss(), viteSingleFile()],
    base: './',
    define: {
      __HIVESWAP_SUPABASE_URL__: JSON.stringify(env.VITE_HIVESWAP_SUPABASE_URL ?? ''),
      __HIVESWAP_SUPABASE_ANON_KEY__: JSON.stringify(env.VITE_HIVESWAP_SUPABASE_ANON_KEY ?? ''),
      __HIVESWAP_GOOGLE_CLIENT_ID__: JSON.stringify(env.VITE_HIVESWAP_GOOGLE_CLIENT_ID ?? ''),
    },
    build: {
      target: 'es2022',
      assetsInlineLimit: 100_000_000,
      // Single-file output is ~1.3MB; suppress Vite's default 500KB chunk warning.
      chunkSizeWarningLimit: 1_500_000,
      cssCodeSplit: false,
    },
  };
});
