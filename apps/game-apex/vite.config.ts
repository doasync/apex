import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  cacheDir: '../../../node_modules/.vite/game-apex',
  plugins: [tsconfigPaths(), react()],
  build: {
    outDir: '../../../dist/apps/game-apex',
    rollupOptions: {
      // Future-proofing for Rolldown
    },
  },
});
