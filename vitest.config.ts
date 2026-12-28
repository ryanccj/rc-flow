import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    exclude: ['references/**', 'node_modules/**', 'dist/**', 'dist-evals/**', 'evals/fixtures/**'],
    environment: 'node',
    testTimeout: 30000
  }
});
