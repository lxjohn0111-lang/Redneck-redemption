import { defineConfig } from 'vite';

// base './' keeps every asset path relative, which CrazyGames needs
// because builds are served from a nested folder on their CDN.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 3000,
    target: 'es2020',
  },
});
