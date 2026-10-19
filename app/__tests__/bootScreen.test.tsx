import React from 'react';
import { act, create } from 'react-test-renderer';
import { CommonActions } from '@react-navigation/native';

import BootScreen from '../src/screens/onboarding/BootScreen';
import { useSessionStore } from '../src/store/sessionStore';

describe('BootScreen', () => {
  const mounted: any[] = [];
  afterEach(() => {
    mounted.splice(0).forEach((t) => act(() => t.unmount()));
    jest.useRealTimers();
  });
  const mount = (dispatch: jest.Mock) => {
    let t: any;
    act(() => {
      t = create(<BootScreen navigation={{ dispatch }} />);
    });
    mounted.push(t);
    return t;
  };

  it('opens the brand plate once the session is known — every launch, whoever is signed in', () => {
    useSessionStore.setState({ authKnown: true, uid: 'u1' });
    const dispatch = jest.fn();
    mount(dispatch);
    expect(dispatch).toHaveBeenCalledWith(CommonActions.reset({ index: 0, routes: [{ name: 'Splash' }] }));
  });

  it('does nothing until auth is known, then opens the brand plate', () => {
    useSessionStore.setState({ authKnown: false, uid: null });
    const dispatch = jest.fn();
    mount(dispatch);
    expect(dispatch).not.toHaveBeenCalled();
    act(() => useSessionStore.setState({ authKnown: true, uid: null }));
    expect(dispatch).toHaveBeenCalledWith(CommonActions.reset({ index: 0, routes: [{ name: 'Splash' }] }));
  });

  it('sends a returning rider to the plate too, not straight to the Garage', () => {
    useSessionStore.setState({ authKnown: true, uid: 'returning' });
    const dispatch = jest.fn();
    mount(dispatch);
    const routes = dispatch.mock.calls[0][0].payload.routes;
    expect(routes.map((r: any) => r.name)).toEqual(['Splash']);
  });
});
