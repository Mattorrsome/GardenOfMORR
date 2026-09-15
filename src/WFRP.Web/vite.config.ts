import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    globals: true, // required for @testing-library/react's auto-cleanup afterEach hook
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.{ts,tsx}'],
    // This sandbox is slow to spawn concurrent worker processes and the
    // default multi-fork pool times out intermittently; one worker is
    // reliable here and the suite is small enough that it costs nothing.
    fileParallelism: false,
    testTimeout: 30000,
  },
});
