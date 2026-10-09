// Unit tests: src/**/*.spec.ts (no database, no network).
// tsconfig.spec.json sets isolatedModules, so tests transpile only and start
// fast; `npm run build` still does the full type check.
module.exports = {
  rootDir: '.',
  roots: ['<rootDir>/src'],
  testRegex: '.*\\.spec\\.ts$',
  moduleFileExtensions: ['js', 'json', 'ts'],
  transform: { '^.+\\.(t|j)s$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json' }] },
  transformIgnorePatterns: ['/node_modules/(?!(otplib|@otplib|@scure|@noble)/)'],
  testEnvironment: 'node',
};
