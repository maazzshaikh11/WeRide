import React from 'react';
import { AppState } from 'react-native';
import { act, create } from 'react-test-renderer';
import HomeMap, { type HomeMapHandle } from '../src/screens/garage/parts/HomeMap';

describe('home map', () => {
  it('follows a real location, lets the rider pan and recenter, and unmounts when hidden', async () => {
    Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
    const onMapPress = jest.fn();
    const mapRef = React.createRef<HomeMapHandle>();
    let tree: ReturnType<typeof create>;
    await act(async () => {
      tree = create(<HomeMap ref={mapRef} focused position={{ lat: 19, lng: 72 }} onMapPress={onMapPress} />);
      await Promise.resolve();
    });
    const find = (name: string) => tree!.root.findByType(name as any);
    expect(find('Camera').props.followUserLocation).toBe(true);
    expect(find('UserLocation').props.visible).toBe(true);
    act(() => find('MapView').props.onPress());
    expect(onMapPress).toHaveBeenCalledTimes(1);
    act(() => find('MapView').props.onRegionDidChange({ properties: { isUserInteraction: true, animated: false } }));
    expect(find('Camera').props.followUserLocation).toBe(false);
    expect(tree!.root.findByProps({ accessibilityLabel: 'Recenter map on my location' })).toBeTruthy();
    act(() => mapRef.current!.recenter());
    expect(find('Camera').props.followUserLocation).toBe(true);
    act(() => tree!.update(<HomeMap focused={false} position={{ lat: 19, lng: 72 }} />));
    expect(tree!.root.findAllByType('MapView' as any)).toHaveLength(0);
    act(() => tree!.unmount());
  });
});
