import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// The example runs against the source of the package, so no build step is needed first.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { 'react-lens-wall': fileURLToPath(new URL('../src/index.ts', import.meta.url)) },
  },
});
