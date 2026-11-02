import { defineConfig } from 'vitest/config';

// Gate lane, no database: the error-classification helpers (pure functions over
// an error shape) and the seed's video slide builder (prisma/seed-video.ts).
export default defineConfig({
  test: { environment: 'node', include: ['src/**/*.test.ts', 'prisma/**/*.test.ts'] },
});
