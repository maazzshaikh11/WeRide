import React from 'react';
import { act, create } from 'react-test-renderer';
import TicketMap from '../src/screens/garage/parts/TicketMap';
import { ThemeContext, buildTheme } from '../src/theme/ThemeProvider';
import { THEMES } from '../src/theme/palettes';

jest.mock('../src/services/idToken', () => ({ getIdToken: jest.fn(async () => 'test-token') }));

test('uses one authenticated road-map preview with the route on top', async () => {
  let tree: ReturnType<typeof create>;
  await act(async () => {
    tree = create(<ThemeContext.Provider value={buildTheme('demo', THEMES.demo.light)}><TicketMap points={[{ lat: 19.15, lng: 72.83 }, { lat: 18.94, lng: 72.84 }]} /></ThemeContext.Provider>);
    await Promise.resolve();
  });
  act(() => tree!.root.findByProps({ testID: 'ticket-map' }).props.onLayout({ nativeEvent: { layout: { width: 350 } } }));
  const fallback = tree!.root.findByProps({ testID: 'ticket-map-road-preview' });
  expect(fallback.props.source.uri).toMatch(/\/staticmap\?bbox=/);
  expect(fallback.props.source.headers.Authorization).toBe('Bearer test-token');
  expect(tree!.root.findAllByProps({ testID: 'ticket-map-tile' })).toHaveLength(0);
  act(() => fallback.props.onLoad());
  expect(tree!.root.findAllByProps({ testID: 'ticket-map-route-overlay' }).length).toBeGreaterThan(0);
  act(() => tree!.unmount());
});
