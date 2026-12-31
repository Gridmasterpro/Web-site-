import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Sandbox preview config ONLY (not committed to the deploy pipeline):
// binds 0.0.0.0 and accepts the platform's proxied preview host so the
// site can be shown live. The production vite.config.js stays locked down.
export default defineConfig(() => ({
  base: '/',
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: true,
  },
}));
