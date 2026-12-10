import { navigationRef, resetRoot } from '../src/navigation/navigationRef';

test('opening the live map keeps Home underneath it for Android Back', () => {
  const ready = jest.spyOn(navigationRef, 'isReady').mockReturnValue(true);
  const reset = jest.spyOn(navigationRef, 'reset').mockImplementation(() => undefined);
  resetRoot('Live', { groupId: 'ride-1' });
  expect(reset).toHaveBeenCalledWith({ index: 1, routes: [{ name: 'GarageTabs' }, { name: 'Live', params: { groupId: 'ride-1' } }] });
  ready.mockRestore();
  reset.mockRestore();
});
