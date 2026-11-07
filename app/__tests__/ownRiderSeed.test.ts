/** Bug: two "me" dots — a stale crew seed/echo of our own position. */
import { withoutOwnRider } from '../src/store/ridersStore';

const doc = (rider_id: string) => ({ rider_id, lat: 18.52, lng: 73.85 });

describe('own rider is never seeded into the crew layer', () => {
  it('drops our own payload and keeps everybody else', () => {
    const docs = [doc('me'), doc('meera'), doc('zoya')];
    expect(withoutOwnRider(docs, 'me').map((d) => d.rider_id)).toEqual(['meera', 'zoya']);
  });

  it('is case-insensitive and survives a missing uid', () => {
    expect(withoutOwnRider([doc('ME')], 'me')).toHaveLength(0);
    expect(withoutOwnRider([doc('me')], null)).toHaveLength(1);
  });

  it('keeps payloads without a rider_id (they are rejected later, not silently lost)', () => {
    expect(withoutOwnRider([{ lat: 1, lng: 2 }], 'me')).toHaveLength(1);
  });
});
