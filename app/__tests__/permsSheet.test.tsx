/**
 * The permissions sheet must tell the rider the truth about BACKGROUND location:
 * without "Allow all the time" the ride cannot be tracked with the screen off,
 * and Android shows no dialog for it — so the sheet says so and opens settings.
 */
jest.mock('../src/services/permissionsService', () => ({
  ...jest.requireActual('../src/services/permissionsService'),
  hasAlwaysLocation: jest.fn().mockResolvedValue(false),
  getPermissionStatus: jest.fn().mockResolvedValue('granted'),
}));

import React from 'react';
import { act, create } from 'react-test-renderer';
import PermsSheet from '../src/sheets/PermsSheet';
import { ThemeContext, buildTheme } from '../src/theme/ThemeProvider';
import { THEMES } from '../src/theme/palettes';

describe('PermsSheet', () => {
  it('shows the reason it opened and the background-location row with a way to fix it', async () => {
    let t!: ReturnType<typeof create>;
    await act(async () => {
      t = create(
        <ThemeContext.Provider value={buildTheme('demo', THEMES.demo.dark)}>
          <PermsSheet visible reason="We cannot track this ride with the screen off." onClose={() => undefined} />
        </ThemeContext.Provider>,
      );
    });
    // The reason is on screen.
    const reasons = t.root.findAll((n) => n.props?.testID === 'perm-reason');
    expect(reasons.length).toBeGreaterThan(0);
    // The background row says what is missing and can be acted on.
    const rows = t.root.findAll((n) => n.props?.testID === 'perm-background-location');
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows[0].props)).toContain('Background location');
    expect(JSON.stringify(rows[0].props)).toContain('cannot track you with the screen off');
    await act(async () => t.unmount());
  });
});
