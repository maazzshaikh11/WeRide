/**
 * Mock SOS Event Producer (Phase 1).
 * Generates mock sos_event matching contracts/sos_event.json.
 * Test fixture — not exported from the package root, never writes to Firestore.
 */

import { HLC } from '../hlc/hlc';

/**
 * Generate a mock sos_event matching the exact contract schema.
 * Pure function - no Firebase dependency. Tests use this directly.
 * @param riderId - The rider who triggered the SOS
 * @param groupId - The group ID
 * @param lat - Latitude coordinate
 * @param lng - Longitude coordinate
 * @returns Generated SOS event object
 */
export function generateMockSosEvent(
  riderId: string,
  groupId: string,
  lat: number,
  lng: number
) {
  const hlc = HLC.fresh();
  
  // Generate unique sos_id
  const sosId = `mock_sos_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  
  const sosEvent = {
    sos_id: sosId,
    rider_id: riderId,
    group_id: groupId,
    lat: lat,
    lng: lng,
    created_at_hlc: hlc.now(),
    resolved: false,
    resolved_at_hlc: null,
  };
  
  return sosEvent;
}
