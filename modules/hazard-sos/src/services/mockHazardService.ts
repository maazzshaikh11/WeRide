/**
 * Mock Hazard Cluster Producer (Phase 1).
 * Generates mock hazard_cluster matching contracts/hazard_cluster.json.
 * Test fixture — not exported from the package root, never writes to Firestore.
 */

import { HLC } from '../hlc/hlc';

// Hazard types from contract
const HAZARD_TYPES = ['pothole', 'oil_spill', 'accident', 'debris', 'other'] as const;

/**
 * Generate a mock hazard_cluster matching the exact contract schema.
 * Pure function - no Firebase dependency. Tests use this directly.
 * @param groupId - The group ID for this hazard cluster
 * @returns Generated hazard cluster object
 */
export function generateMockHazardCluster(groupId: string) {
  const hlc = HLC.fresh();
  
  // Generate random values
  const clusterId = `mock_cluster_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const hazardType = HAZARD_TYPES[Math.floor(Math.random() * HAZARD_TYPES.length)];
  
  // Random coordinates (roughly within a typical region)
  const baseLat = 37.7749; // San Francisco area as example
  const baseLng = -122.4194;
  const centroidLat = baseLat + (Math.random() - 0.5) * 0.1;
  const centroidLng = baseLng + (Math.random() - 0.5) * 0.1;
  
  // Generate bounding box (4 points around centroid)
  const offset = 0.0005; // roughly 50m
  const polygonPoints: [number, number][] = [
    [centroidLat - offset, centroidLng - offset], // bottom-left
    [centroidLat - offset, centroidLng + offset], // bottom-right
    [centroidLat + offset, centroidLng + offset], // top-right
    [centroidLat + offset, centroidLng - offset], // top-left
  ];
  
  // Random report count (1-5 for mock)
  const reportCount = Math.floor(Math.random() * 5) + 1;
  
  // Calculate hazard score: min(1, reportCount / 5) * recencyDecay
  // For mock, recencyDecay = 1 (just created)
  const hazardScore = Math.min(1.0, reportCount / 5);
  
  const cluster = {
    cluster_id: clusterId,
    group_id: groupId,
    hazard_type: hazardType,
    centroid_lat: centroidLat,
    centroid_lng: centroidLng,
    polygon_points: polygonPoints,
    report_count: reportCount,
    hazard_score: hazardScore,
    created_at_hlc: hlc.now(),
    status: 'active' as const,
  };
  
  return cluster;
}
