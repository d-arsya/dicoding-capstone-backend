import { defineConfig } from 'vitest/config';

if (process.env.CI && !process.env.TEST_DATABASE_URL?.trim()) {
  throw new Error(
    'CI requires TEST_DATABASE_URL for the PostgreSQL test suites',
  );
}

export default defineConfig({
  test: {
    include: ['test/**/*.spec.ts', 'test/**/*.e2e-spec.ts'],
    environment: 'node',
    clearMocks: true,
    fileParallelism: false,
  },
});
