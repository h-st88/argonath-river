import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base ensures assets resolve cleanly on GitHub Pages subpaths
  // (https://<username>.github.io/<repo>/) as well as custom domains and local dev.
  base: './',
  build: {
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three/examples/')) return 'three-extras';
          if (id.includes('node_modules/three/')) return 'three-core';
        },
      },
    },
  },
});
