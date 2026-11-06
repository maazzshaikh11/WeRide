/**
 * MAP_DEBUG_LOG (temporary ride capture): the CSV cell rule and the "off under
 * jest" guarantee — the capture must never start a timer or a share in tests.
 */
import { Share } from 'react-native';
import { csvNum, exportMapDebugLogs } from '../src/services/mapDebugLog';

describe('mapDebugLog', () => {
  it('writes finite numbers and leaves unknown values empty, never NaN', () => {
    expect(csvNum(12.5)).toBe('12.5');
    expect(csvNum(0)).toBe('0');
    expect(csvNum(-3)).toBe('-3');
    expect(csvNum(NaN)).toBe('');
    expect(csvNum(Infinity)).toBe('');
    expect(csvNum(undefined)).toBe('');
    expect(csvNum(null)).toBe('');
  });

  it('does not capture or share under jest', async () => {
    const share = jest.spyOn(Share, 'share');
    await exportMapDebugLogs();
    expect(share).not.toHaveBeenCalled();
    share.mockRestore();
  });
});
