import { defineConfig } from 'vitest/config'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    env: {
      JWT_SECRET: 'vitest-test-secret-not-for-production',
      // Nothing listens on port 1: a test that forgets to mock the DB fails instead of reaching a real one.
      DATABASE_URL: 'postgres://test:test@127.0.0.1:1/none',
    },
    coverage: {
      provider: 'v8',
      reporter: ['lcov'],
      reportsDirectory: '../coverage/backend',
      include: ['src/lib/**'],
      exclude: [
        'src/lib/db/**',
        'src/lib/email/**',
        'src/lib/ingestion/**',
        'src/lib/notifications/**',
        'src/lib/location-images/**',
        'src/lib/poi/**',
        'src/lib/trip-bucket/mapbox-matrix.ts',
        'src/lib/trip-bucket/smart-build.ts',
        'src/lib/startup-check.ts',
        'src/lib/public-trips/**',
      ],
    },
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
})
