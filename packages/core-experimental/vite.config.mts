import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

const isLeakTest = process.env.LEAK_TEST === 'true';

export default defineConfig({
  test: {
    reporters: 'default',
    typecheck: { ignoreSourceErrors: true },
    include: [relativePath('./src/__tests__/**/*.test.ts')],
    exclude: isLeakTest
      ? [relativePath('./node_modules/**')]
      : [
          relativePath('./src/__tests__/**/*.leak.test.ts'),
          relativePath('./src/__tests__/**/*.gc.leak.ts'),
        ],
  },
  plugins: [tsconfigPaths()],
});

function relativePath(path: string) {
  return resolve(dirname(fileURLToPath(import.meta.url)), path);
}
