import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    hookTimeout: 120_000,
    testTimeout: 240_000,
    fileParallelism: false,
    env: {
      NODE_ENV: 'test',
    },
  },
});
