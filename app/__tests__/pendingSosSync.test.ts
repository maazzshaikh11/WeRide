import { pendingSosGroups } from '../src/services/pendingSosSync';
import type { QueuedOperation } from '@hazard/crdt/localQueue';

it('recovers the signed-in rider’s queued SOS groups after restart without using another account’s queue', () => {
  const event = (id: string, rider: string, group: string): QueuedOperation => ({
    id, type: 'sos_event', created_at_hlc: '1-0', retry_count: 0,
    data: { sos_id: id, rider_id: rider, group_id: group, lat: 1, lng: 2, created_at_hlc: '1-0' },
  });
  expect(pendingSosGroups([event('1', 'me', 'a'), event('2', 'me', 'a'), event('3', 'other', 'b')], 'me', null)).toEqual(['a']);
  expect(pendingSosGroups([event('1', 'me', 'a')], 'me', 'a')).toEqual(['a']);
});
