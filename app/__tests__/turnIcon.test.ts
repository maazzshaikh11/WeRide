/** The maneuver icon: a U-turn must never render as a plain right arrow. */
import { turnIcon } from '../src/screens/map/live/TurnGuide';
import type { TurnStep } from '../src/models/routeResponse';

const step = (over: Partial<TurnStep>): TurnStep => ({
  lat: 19.15, lng: 72.83, instruction: '', distance: 100, driveTime: 20, maneuverType: 'turn', ...over,
});

describe('turnIcon', () => {
  it('shows a U-turn when the provider says uturn (no hyphen) and the geometry looks like a 90° bend', () => {
    expect(turnIcon(step({ maneuverType: 'turn', modifier: 'uturn', instruction: 'Make a U-turn onto Link Road' }), 90)).toBe('auturn');
  });

  it('shows a U-turn when only the instruction says it', () => {
    expect(turnIcon(step({ maneuverType: 'turn', modifier: 'left', instruction: 'Make a U-turn and continue on Goregaon Link Road' }), 90)).toBe('auturn');
  });

  it('a plain right turn is still a right arrow', () => {
    expect(turnIcon(step({ maneuverType: 'turn', modifier: 'right', instruction: 'Turn right onto Ghodbunder Road' }), 90)).toBe('aright');
  });

  it('arrive and roundabouts keep their icons', () => {
    expect(turnIcon(step({ maneuverType: 'arrive', instruction: 'Arrive at your destination' }), null)).toBe('pin');
    expect(turnIcon(step({ maneuverType: 'roundabout', instruction: 'At the roundabout, take the second exit' }), 90)).toBe('aroundb');
  });
});
