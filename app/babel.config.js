module.exports = {
  presets: ['module:metro-react-native-babel-preset'],
  plugins: [
    [
      'module:react-native-dotenv',
      {
        moduleName: '@env',
        // Metro/dev builds read the real app/.env. Jest must NOT: the compile-time
        // inlined values are invisible to jest mocks (the '@env' module import never
        // stays in the output) and let a developer's private .env values leak into
        // test expectations (the stale-babel-cache failure class: tests change
        // behaviour when someone edits .env without touching code). With an
        // empty/missing .env.test every '@env' binding is cleanly undefined in
        // tests, so the platform/service fallbacks in src/services/endpoints.ts and
        // the geocoder no-token paths are what the suites actually exercise.
        path: process.env.JEST_WORKER_ID ? '.env.test' : '.env',
        safe: false,
        allowUndefined: true,
      },
    ],
  ],
};
