test('probe resolution', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const RN = require('react-native');
  console.log('RN DIR =', (RN as any).__TEST__ ?? 'no-mark', 'resolve =', require.resolve('react-native'));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const P = require('react-native/Libraries/Utilities/Platform');
  console.log('P conds resolve =', require.resolve('react-native/Libraries/Utilities/Platform'));
  console.log('P.OS =', (P as any).OS);
  expect(true).toBe(true);
});
