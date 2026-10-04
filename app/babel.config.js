module.exports = {
  presets: ['module:metro-react-native-babel-preset'],
  plugins: [
    ['module:react-native-dotenv', {
      moduleName: '@env',
      path: '.env',
      safe: false,
      allowUndefined: true,
    }],
    // Reanimated plugin must be listed last (Phase 0).
    'react-native-reanimated/plugin',
  ],
};
