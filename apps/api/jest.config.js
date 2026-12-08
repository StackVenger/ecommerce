/**
 * Unit tests: src/**\/*.spec.ts. E2E tests use test/jest-e2e.json.
 *
 * ts-jest runs with isolatedModules (transpile only): type-checking is
 * `tsc`'s job, and per-file type errors elsewhere in the app shouldn't stop
 * an unrelated unit test from running.
 *
 * @type {import('jest').Config}
 */
module.exports = {
  displayName: 'api',
  rootDir: '.',
  testEnvironment: 'node',
  moduleFileExtensions: ['ts', 'js', 'json'],
  testRegex: 'src/.*\\.spec\\.ts$',
  transform: {
    '^.+\\.ts$': ['ts-jest', { isolatedModules: true }],
  },
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  setupFilesAfterEnv: ['<rootDir>/test/jest-setup.ts'],
  collectCoverageFrom: ['src/**/*.ts', '!src/**/*.spec.ts', '!src/main.ts'],
  coverageDirectory: 'coverage',
};
