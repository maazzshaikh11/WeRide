const mockIo = jest.fn();
jest.mock('socket.io-client', () => ({ io: (...a: unknown[]) => mockIo(...a) }));

test('probe socket url', () => {
  const fake = { on: jest.fn(), connect: jest.fn(), disconnect: jest.fn(), emit: jest.fn() };
  mockIo.mockReturnValue(fake as unknown);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getLocationSocket } = require('../src/services/socketService');
  getLocationSocket();
  console.log('IO CALLED WITH =', mockIo.mock.calls[0]?.[0]);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Platform } = require('react-native');
  console.log('PLATFORM AFTER =', Platform.OS, 'hasAuth =', Platform.constants?.isTesting);
  expect(true).toBe(true);
});
