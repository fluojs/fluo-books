import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tooling/docs/*.test.ts'],
  },
});
