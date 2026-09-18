import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Dev-only same-origin illusion: WFRP.Api serves WFRP.Web as static files in production
    // (spine runtime diagram), so `npm run dev` proxies /api to the API's default Kestrel port
    // rather than teaching the client a second, prod-only base URL.
    proxy: { '/api': { target: 'http://localhost:5109', changeOrigin: true } },
  },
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
