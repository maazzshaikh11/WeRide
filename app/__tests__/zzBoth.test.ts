test('probe both', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const env = require('@env');
  console.log('ENV =', JSON.stringify(env));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ep = require('../src/services/endpoints');
  console.log('SB =', (ep as any).SOCKET_BASE_URL);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const env2 = require('@env');
  console.log('ENV2 =', JSON.stringify(env2));
  expect(true).toBe(true);
});
