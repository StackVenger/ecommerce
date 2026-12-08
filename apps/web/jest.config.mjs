// next/jest has no "exports" map, so Node's ESM loader needs the .js path.
import nextJest from 'next/jest.js';

const createJestConfig = nextJest({ dir: './' });

const config = {
  displayName: 'web',
  testEnvironment: 'jsdom',
  setupFiles: ['<rootDir>/jest.env.ts'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.ts'],
  testMatch: ['<rootDir>/src/**/*.test.{ts,tsx}', '<rootDir>/test/**/*.test.{ts,tsx}'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@ecommerce/ui$': '<rootDir>/../../packages/ui/src',
    '^@ecommerce/ui/(.*)$': '<rootDir>/../../packages/ui/src/$1',
    '\\.(css|less|scss|sass)$': 'identity-obj-proxy',
  },
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/**/*.d.ts',
    '!src/**/index.ts',
    '!src/app/layout.tsx',
  ],
  coverageThreshold: {
    global: { branches: 60, functions: 65, lines: 70, statements: 70 },
  },
};

export default createJestConfig(config);
