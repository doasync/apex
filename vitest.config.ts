import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';
import path from 'path';

export default defineConfig({
  plugins: [react() as any],
  resolve: {
    alias: {
      '@effector-model/core-experimental': path.resolve(
        __dirname,
        './packages/core-experimental/src/index.ts',
      ),
      '@effector/model': path.resolve(
        __dirname,
        './packages/core/src/index.ts',
      ),
      '@effector/model-react': path.resolve(
        __dirname,
        './packages/react/src/index.tsx',
      ),
      '@effector-model/core-advanced': path.resolve(
        __dirname,
        './packages/core-advanced/src/index.ts',
      ),
      '@effector/model-apex': path.resolve(
        __dirname,
        './packages/core-apex/index.ts',
      ),
    },
  },
  test: {
    globals: true,
    setupFiles: ['./tools/vitest/setup-console.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/e2e/**', '**/*.spec.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['apps/game-apex/src/**'],
    },
  },
  optimizeDeps: {
    include: [
      'vitest-browser-react',
      'effector',
      'effector-react',
      'vitest/browser',
    ],
  },
});
