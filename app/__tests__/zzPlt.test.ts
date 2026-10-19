import { Platform } from 'react-native';

test('platform', () => {
  console.log('PLATFORM.OS =', Platform.OS);
  expect(true).toBe(true);
});
