import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(() => ({
  // Absolute base so deep links like /services load their assets correctly
  base: '/',
  plugins: [react()],
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          lucide: ['lucide-react']
        }
      }
    }
  },
  server: {
    // Bind to localhost only: a network-exposed Vite dev server is a remote
    // code execution risk (GHSA-p4f5-76q4-ffq7). Use `--host` explicitly on
    // the command line if you ever need LAN access, and never on a public
    // network. allowedHosts stays locked down to localhost.
    host: '127.0.0.1',
    port: 3000,
    allowedHosts: ['localhost', '127.0.0.1']
  },
  preview: {
    host: '127.0.0.1',
    port: 3000,
    allowedHosts: ['localhost', '127.0.0.1']
  }
}));
