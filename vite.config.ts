import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// GitHub Pages serves the site from /<repo>/ ; override with BASE_PATH if forked/renamed.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/moss-studio/',
  plugins: [react()],
  test: { environment: 'node' },
});
