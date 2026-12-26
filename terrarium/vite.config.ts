import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // the native shells load the build from the app bundle
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 60000 },
} as any);
