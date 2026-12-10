import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Browser devices run Safari 16.4 or later (Tailwind 4 requirement, DESIGN_SYSTEM §16.5).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The favicon (DESIGN_SYSTEM §6.1) is shared with the console.
  publicDir: '../../packages/ui/brand',
  build: { target: 'safari16.4', outDir: 'dist' },
  server: { proxy: { '/api': 'http://127.0.0.1:47820' } },
});
