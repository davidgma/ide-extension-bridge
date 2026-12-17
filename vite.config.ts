/**
 * Vite Build & Development Server Configuration for Monarch IDE.
 * Configures React + Tailwind CSS v4 plugins, `@` root path alias, vendor chunk splitting
 * for long-term GitHub Pages browser caching, and AI Studio HMR environment flags.
 *
 * Official Documentation:
 * - Vite Configuration Reference: https://vite.dev/config/
 * - Rollup / Rolldown Output Chunks: https://vite.dev/guide/build.html#chunking-strategy
 */

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('@monaco-editor')) return 'monaco-vendor';
            if (id.includes('lucide-react')) return 'lucide-vendor';
            if (id.includes('react-dom') || id.includes('/react/')) return 'react-vendor';
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
