import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  base: './',
  server: {
    port: 5173,
    open: false,
    watch: {
      ignored: [
        '**/desktop/**',
        '**/.exe-cache/**',
        '**/server/**',
        '**/tests/**',
        '**/installer/**'
      ]
    },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true
      }
    }
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        software: resolve(__dirname, 'software.html'),
        bundles: resolve(__dirname, 'bundles.html'),
        installer: resolve(__dirname, 'installer.html'),
        about: resolve(__dirname, 'about.html')
      }
    }
  }
});
