test('probe endpoints', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ep = require('../src/services/endpoints');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Platform } = require('react-native');
  console.log('SB =', (ep as any).SOCKET_BASE_URL, 'RB =', (ep as any).ROUTING_BASE_URL, 'Platform.OS =', (Platform as any).OS);
  expect(true).toBe(true);
});
