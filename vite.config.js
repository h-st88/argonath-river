import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base ensures assets resolve cleanly on GitHub Pages subpaths
  // (https://<username>.github.io/<repo>/) as well as custom domains and local dev.
  base: './',
});
