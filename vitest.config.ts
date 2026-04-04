import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'server',
          environment: 'node',
          include: [
            'server/**/*.test.ts',
            'tests/server/**/*.test.ts',
          ],
        },
      },
      {
        test: {
          name: 'client',
          environment: 'happy-dom',
          include: [
            'app/**/*.test.ts',
            'tests/client/**/*.test.ts',
          ],
        },
      },
    ],
  },
})
