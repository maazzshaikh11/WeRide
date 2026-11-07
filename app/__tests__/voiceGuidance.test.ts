/** B5 — voice scheduling: trigger bounds, repeat at 50 m, stale deferral, mute. */
import {
  VOICE_AGAIN_M,
  VOICE_MAX_M,
  VOICE_MIN_M,
  VOICE_STALE_MS,
  announcementFor,
  instructionText,
  isDeferredStale,
  isVoiceMuted,
  setVoiceMuted,
  triggerDistanceM,
} from '../src/services/voiceGuidance';

describe('voice guidance scheduling', () => {
  it('announces 20 s ahead, bounded to 150-600 m', () => {
    expect(triggerDistanceM(2)).toBe(VOICE_MIN_M); // 40 m -> floor
    expect(triggerDistanceM(5)).toBe(VOICE_MIN_M);
    expect(triggerDistanceM(10)).toBe(200); // 10 x 20
    expect(triggerDistanceM(40)).toBe(VOICE_MAX_M); // 800 -> cap
  });

  it('one announcement per maneuver, then a repeat only at 50 m', () => {
    const key = 'turn-1';
    expect(announcementFor({ stepKey: key, distanceM: 400, speedMps: 10, last: null })).toBeNull();
    expect(announcementFor({ stepKey: key, distanceM: 200, speedMps: 10, last: null })).toEqual({ stepKey: key, stage: 'far' });
    // Already announced this maneuver: nothing until the 50 m repeat.
    expect(announcementFor({ stepKey: key, distanceM: 120, speedMps: 10, last: { stepKey: key, stage: 'far' } })).toBeNull();
    expect(announcementFor({ stepKey: key, distanceM: VOICE_AGAIN_M, speedMps: 10, last: { stepKey: key, stage: 'far' } })).toEqual({ stepKey: key, stage: 'near' });
    // And never twice at the same stage.
    expect(announcementFor({ stepKey: key, distanceM: 10, speedMps: 10, last: { stepKey: key, stage: 'near' } })).toBeNull();
    // A NEW maneuver re-arms immediately.
    expect(announcementFor({ stepKey: 'turn-2', distanceM: 350, speedMps: 20, last: { stepKey: key, stage: 'near' } })).toEqual({ stepKey: 'turn-2', stage: 'far' });
  });

  it('drops a deferred instruction that waited too long or belongs to an old maneuver', () => {
    const d = { stepKey: 'a', atMs: 1000 };
    expect(isDeferredStale(d, 'b', 1200)).toBe(true);
    expect(isDeferredStale(d, 'a', 1000 + VOICE_STALE_MS + 1)).toBe(true);
    expect(isDeferredStale(d, 'a', 1000 + 100)).toBe(false);
    expect(isDeferredStale(null, 'a', 0)).toBe(true);
  });

  it('formats an instruction with a rounded distance', () => {
    expect(instructionText(312, 'Turn left onto FC Road')).toBe('In 300 metres, turn left onto FC Road');
    expect(instructionText(48, 'Arrive at the stop')).toBe('In 50 metres, arrive at the stop');
  });

  it('mute persists through the setter', () => {
    setVoiceMuted(true);
    expect(isVoiceMuted()).toBe(true);
    setVoiceMuted(false);
    expect(isVoiceMuted()).toBe(false);
  });
});
