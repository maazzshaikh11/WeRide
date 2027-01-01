import React from 'react';
import { act, create } from 'react-test-renderer';
import { useRouteStore } from '@routing/client/routeStore';
import TurnGuide from '../src/screens/map/live/TurnGuide';
import { ThemeContext, buildTheme } from '../src/theme/ThemeProvider';
import { THEMES } from '../src/theme/palettes';

it('shows the upcoming turn on the visible banner while stationary even with a misleading heading', () => {
  useRouteStore.setState({ route: {
    route_id: 'shared', path_points: [[19, 72], [19.01, 72], [19.01, 72.01]],
    distance_km: 2, eta_minutes: 3, safety_score: 1, recalculated_at_hlc: '1:0',
    turn_steps: [{ lat: 19.01, lng: 72, instruction: 'Turn right', distance: 100, driveTime: 20, maneuverType: 'turn' }],
  }, lastValidLocation: {
    rider_id: 'r', group_id: 'g', timestamp_hlc: '1:0', lat: 19.005, lng: 72,
    speed_mps: 0, heading_deg: 90, accuracy_m: 5, spoof_flag: false, nis_score: 0,
  } });
  let tree!: ReturnType<typeof create>;
  act(() => { tree = create(<ThemeContext.Provider value={buildTheme('demo', THEMES.demo.dark)}><TurnGuide /></ThemeContext.Provider>); });
  expect(tree.root.findAll((node) => node.props.children === 'Turn right').length).toBeGreaterThan(0);
  act(() => tree.unmount());
});
