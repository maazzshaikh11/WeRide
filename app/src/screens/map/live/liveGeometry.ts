/**
 * Pure helpers for the live ride screen. Everything here is derived from real
 * data only: the rider's own verified fix and the other riders' verified
 * locations from the socket/Firestore seed. Nothing is simulated; when there is
 * nothing to measure the result is `null` and the UI shows nothing.
 */
import { haversineMeters } from '../../../utils/geoUtils';
import type { RiderEntry } from '../../../store/ridersStore';
import type { PlateTone } from '../../../theme/palettes';
import type { IconName } from '../../../ui';
import type { Units } from '../../../models/domain';
import { formatShortDistance, formatSpread } from '../../../utils/units';
import { extractHlcPhysical } from '../overlays/riderMarkerState';

export interface LatLng {
  lat: number;
  lng: number;
}

/** Past this spread the crew counts as split up (demo.html: "Everyone is within 600 m"). */
export const GAP_THRESHOLD_M = 600;

/** Riders worth measuring against: a fresh, verified fix (marker GREEN), never the rider themself. */
export function freshRiders(riders: ReadonlyMap<string, RiderEntry>, selfId?: string | null): RiderEntry[] {
  const out: RiderEntry[] = [];
  riders.forEach((r, id) => {
    if (id === selfId || r.location.rider_id === selfId) return;
    if (r.markerState !== 'GREEN') return;
    if (!Number.isFinite(r.location.lat) || !Number.isFinite(r.location.lng)) return;
    out.push(r);
  });
  return out;
}

/** Distance in metres to the nearest of `others`, or null when there is nobody to measure. */
export function nearestRider(
  own: LatLng | null | undefined,
  others: readonly RiderEntry[],
): { riderId: string; distanceM: number } | null {
  if (!own || !Number.isFinite(own.lat) || !Number.isFinite(own.lng)) return null;
  let best: { riderId: string; distanceM: number } | null = null;
  for (const r of others) {
    const d = haversineMeters(own.lat, own.lng, r.location.lat, r.location.lng);
    if (best === null || d < best.distanceM) best = { riderId: r.location.rider_id, distanceM: d };
  }
  return best;
}

/**
 * The floating label beside the avatar: "100m" under a kilometre (rounded to the
 * nearest 10 m so it does not flicker with GPS noise), "1.2km" beyond.
 */
export function formatGap(metres: number): string {
  if (!Number.isFinite(metres) || metres < 0) return '';
  if (metres < 10) return '<10m';
  if (metres < 1000) {
    const r = Math.round(metres / 10) * 10;
    return r >= 1000 ? '1.0km' : `${r}m`;
  }
  return `${(metres / 1000).toFixed(1)}km`;
}

/** "650 m" / "1.2 km" — how a distance reads on a card (roomier than formatGap). */
export function formatDistanceM(metres: number): string {
  if (!Number.isFinite(metres) || metres < 0) return '';
  if (metres < 1000) return `${Math.round(metres)} m`;
  return `${(metres / 1000).toFixed(1)} km`;
}

/** How far an SOS is from the rider's own fix — the card's answer replaces raw coordinates. */
export function sosDistanceLine(own: LatLng | null | undefined, sos: LatLng): string | null {
  if (!own) return null;
  return formatDistanceM(haversineMeters(own.lat, own.lng, sos.lat, sos.lng));
}

/** Largest distance between any two points (the crew's spread). */
export function groupSpreadM(points: readonly LatLng[]): number {
  let max = 0;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      max = Math.max(max, haversineMeters(points[i].lat, points[i].lng, points[j].lat, points[j].lng));
    }
  }
  return max;
}

export interface LiveStatus {
  /** Stable key so the plate only re-animates when the state really changes. */
  key: 'sos' | 'no-signal' | 'no-fix' | 'gps-weak' | 'arriving' | 'hazard' | 'signal' | 'crew-event' | 'stop-ahead' | 'rider-no-signal' | 'solo' | 'gap' | 'together';
  tone: PlateTone;
  icon: IconName;
  title: string;
  subtitle?: string;
}

/** An active hazard cluster ahead of the rider on the route (name already resolved, e.g. "Pothole"). */
export interface PlateHazard {
  id: string;
  name: string;
  distanceM: number;
  reportCount: number;
}
/** A quick signal received from a crew member (shown ~15 s). */
export interface PlateSignal {
  name: string;
  label: string;
}
/** A planned stop within 800 m ahead. */
export interface PlateStop {
  name: string;
  distanceM: number;
}
/** A rider whose last fix went stale (marker GREY). */
export interface PlateStale {
  name: string;
  ageS: number;
}

export interface LiveStatusInput {
  /** The rider's own verified position, if any. */
  own: LatLng | null;
  /** Fresh verified crew members (see freshRiders). */
  others: readonly RiderEntry[];
  /** The live socket dropped after having been up. */
  signalLost: boolean;
  /** Someone else's SOS is active (their rider id). */
  sosFrom: string | null;
  hazard?: PlateHazard | null;
  signal?: PlateSignal | null;
  /** A transient crew notice (e.g. a rider left the ride) — same slot as a signal. */
  event?: { name: string; label: string } | null;
  stop?: PlateStop | null;
  staleRider?: PlateStale | null;
  /** A6: this rider's own GPS went weak — the puck is dead-reckoned. */
  gpsWeak?: boolean;
  /** B1: distance to the destination while closing in, metres (null = not yet). */
  arrivingM?: number | null;
  /** Rider id -> display name (defaults to "Rider 1234"). */
  nameOf?: (riderId: string) => string;
  units?: Units;
}

const shortId = (id: string) => `Rider ${id.slice(-4)}`;

import { preparedRoute } from '../../../utils/routeGeo';

/** B3.2: one rider in the strip, ordered leader-first. */
export interface StripEntry {
  riderId: string;
  /** Metres along the route (null when off route or no route). */
  alongM: number | null;
  /** Gap to the rider's own position, metres. */
  gapM: number | null;
  /** The roster also includes teammates whose location can't currently be measured. */
  status?: 'Live' | 'Stale' | 'Unverified' | 'Waiting';
  sos: boolean;
}

type MeasuredStripEntry = StripEntry & { gapM: number };

/**
 * B3.2: the rider strip. SOS riders are pinned first (and drawn red); everyone
 * else is ordered by progress along the route (leader first). The displayed gap
 * is the straight-line distance between the reported locations. A solo ride
 * returns an empty list, which is how the caller hides the strip.
 */
export function riderStrip(
  own: LatLng | null,
  riders: ReadonlyArray<{ riderId: string; location: LatLng }>,
  routePath: ReadonlyArray<readonly [number, number]> | null | undefined,
  sosIds: ReadonlyArray<string>,
  max = 8,
): { entries: MeasuredStripEntry[]; overflow: number } {
  if (!own || riders.length === 0) return { entries: [], overflow: 0 };
  const prepared = routePath ? preparedRoute(routePath) : null;
  const alongOf = (p: LatLng): number | null => {
    if (!prepared || prepared.path.length < 2) return null;
    // A rider 100 m+ off the line has no meaningful along-route position: the
    // projection would still return a number, which would sort them as if they
    // were on the route.
    const projected = prepared.index.nearest(p);
    return !projected || projected.offM > 100 ? null : projected.alongM;
  };
  const rows: MeasuredStripEntry[] = riders.map((r) => {
    const alongM = alongOf(r.location);
    const gapM = haversineMeters(own.lat, own.lng, r.location.lat, r.location.lng);
    return { riderId: r.riderId, alongM, gapM, sos: sosIds.includes(r.riderId) };
  });
  rows.sort((a, b) => {
    if (a.sos !== b.sos) return a.sos ? -1 : 1; // SOS pinned first
    if (a.alongM != null && b.alongM != null) return b.alongM - a.alongM; // leader first
    if (a.alongM != null) return -1; // on-route before off-route
    if (b.alongM != null) return 1;
    return b.gapM - a.gapM;
  });
  return { entries: rows.slice(0, max), overflow: Math.max(0, rows.length - max) };
}

/** B3: a crew member who is outside the viewport gets an edge chip. */
export interface OffScreenChip {
  riderId: string;
  /** Screen-space direction from the centre, degrees clockwise from north. */
  bearingDeg: number;
  distanceM: number;
  /** 0..1 position along the viewport edge, for placing the chip. */
  edgeX: number;
  edgeY: number;
}

export interface Viewport {
  width: number;
  height: number;
  /** Degrees. */
  west: number;
  south: number;
  east: number;
  north: number;
}

/**
 * B3: chips for riders outside the visible bounds. The chip sits where the
 * bearing from the viewer crosses the padded viewport rectangle, so it points at
 * the rider in screen space as the map rotates. Riders inside the bounds (with a
 * margin, so a marker half off the edge is not duplicated) get no chip.
 */
export function offScreenChips(
  own: LatLng | null,
  riders: ReadonlyArray<{ riderId: string; location: LatLng & { lat: number; lng: number } }>,
  view: Viewport,
  margin = 0.12,
  maxChips = 6,
): OffScreenChip[] {
  if (!own) return [];
  const w = view.east - view.west;
  const h = view.north - view.south;
  if (!(w > 0) || !(h > 0)) return [];
  const mw = w * margin;
  const mh = h * margin;
  const chips: OffScreenChip[] = [];
  for (const r of riders) {
    const { lat, lng } = r.location;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const inside =
      lng >= view.west + mw && lng <= view.east - mw && lat >= view.south + mh && lat <= view.north - mh;
    if (inside) continue;
    const dN = (lat - own.lat) * 111_320;
    const dE = (lng - own.lng) * 111_320 * Math.cos((own.lat * Math.PI) / 180);
    const distanceM = Math.hypot(dN, dE);
    const bearingDeg = (Math.atan2(dE, dN) * 180) / Math.PI;
    // Normalised position of the rider in the viewport (0..1).
    const nx = w > 0 ? (lng - view.west) / w : 0.5;
    const ny = h > 0 ? (view.north - lat) / h : 0.5;
    const cx = nx - 0.5;
    const cy = ny - 0.5;
    // Push the chip to the nearest edge along the ray from the centre.
    const scale = Math.max(Math.abs(cx) / 0.5, Math.abs(cy) / 0.5) || 1;
    chips.push({
      riderId: r.riderId,
      bearingDeg,
      distanceM,
      edgeX: Math.max(0.04, Math.min(0.96, 0.5 + cx / scale)),
      edgeY: Math.max(0.04, Math.min(0.96, 0.5 + cy / scale)),
    });
  }
  return chips.sort((a, b) => a.distanceM - b.distanceM).slice(0, maxChips);
}

/** B1: show the arrival plate from this distance (the Arrive screen takes over on arrival). */
export const ARRIVING_PLATE_M = 200;

/**
 * The one-glance answer to "is the group OK?" — a single plate.
 * Priority: SOS, no signal, no fix, hazard ahead, signal from the crew, stop ahead, rider no signal, solo, gap, together.
 */
export function liveStatus({ own, others, signalLost, sosFrom, hazard, signal, event, stop, staleRider, gpsWeak, arrivingM, nameOf, units = 'km' }: LiveStatusInput): LiveStatus {
  const who = nameOf ?? shortId;
  if (sosFrom) {
    return { key: 'sos', tone: 'red', icon: 'warn', title: 'SOS', subtitle: `${who(sosFrom)} needs help` };
  }
  if (signalLost) {
    return { key: 'no-signal', tone: 'yellow', icon: 'wifioff', title: 'No signal', subtitle: 'Reconnecting. SOS delivery may be delayed.' };
  }
  if (!own) {
    return { key: 'no-fix', tone: 'white', icon: 'gps', title: 'Finding you', subtitle: 'Waiting for a GPS fix' };
  }
  if (hazard) {
    return {
      key: 'hazard', tone: 'yellow', icon: 'haz',
      title: `${hazard.name} ∙ ${formatShortDistance(Math.max(0, hazard.distanceM), units)}`,
      subtitle: `${hazard.reportCount > 1 ? `Reported by ${hazard.reportCount} riders` : 'Reported by a rider'} ∙ ease off`,
    };
  }
  if (signal) {
    return {
      key: 'signal', tone: /^all good$/i.test(signal.label) ? 'green' : 'yellow', icon: 'signal',
      title: `${signal.name} ∙ ${signal.label}`, subtitle: 'Signal from the crew',
    };
  }
  if (event) {
    // The same slot and look as a crew signal — a rider leaving is an event, not a warning.
    return {
      key: 'crew-event', tone: 'yellow', icon: 'signal',
      title: `${event.name} ∙ ${event.label}`, subtitle: 'Crew update',
    };
  }
  if (stop) {
    return {
      key: 'stop-ahead', tone: 'blue', icon: 'cup',
      title: `${stop.name} ∙ ${formatShortDistance(Math.max(0, stop.distanceM), units)}`, subtitle: 'Pull in together',
    };
  }
  if (gpsWeak) {
    return {
      key: 'gps-weak', tone: 'yellow', icon: 'gps',
      title: 'GPS weak', subtitle: 'Position is a dead-reckoned guess',
    };
  }
  if (arrivingM != null && arrivingM <= ARRIVING_PLATE_M) {
    return {
      key: 'arriving', tone: 'green', icon: 'check',
      title: `Arriving ∙ ${formatShortDistance(Math.max(0, arrivingM), units)}`,
      subtitle: 'Your destination is just ahead',
    };
  }

  if (staleRider) {
    return {
      key: 'rider-no-signal', tone: 'yellow', icon: 'wifioff',
      title: `${staleRider.name} ∙ No signal`, subtitle: `Last seen ${Math.max(0, Math.round(staleRider.ageS))} s ago ∙ position held`,
    };
  }
  if (others.length === 0) {
    return { key: 'solo', tone: 'white', icon: 'users', title: 'Riding solo', subtitle: 'No other riders are live yet' };
  }
  const far = others.reduce<{ riderId: string; distanceM: number } | null>((acc, r) => {
    const d = haversineMeters(own.lat, own.lng, r.location.lat, r.location.lng);
    return acc === null || d > acc.distanceM ? { riderId: r.location.rider_id, distanceM: d } : acc;
  }, null);
  const spread = groupSpreadM([own, ...others.map((r) => r.location)]);
  const count = others.length + 1;
  if (spread > GAP_THRESHOLD_M && far) {
    return { key: 'gap', tone: 'yellow', icon: 'warn', title: 'Gap', subtitle: `${who(far.riderId)} is ${formatSpread(far.distanceM, units)} away ∙ send Wait up` };
  }
  return { key: 'together', tone: 'green', icon: 'check', title: 'All together', subtitle: `${count} riders ∙ ${formatSpread(spread, units)} spread` };
}

/** The rider whose marker went GREY most recently, if still plausibly on the ride (stale for under 10 min). */
export function staleRider(riders: ReadonlyMap<string, RiderEntry>, selfId: string | null | undefined, now: number = Date.now()): { riderId: string; ageS: number } | null {
  let best: { riderId: string; ageS: number } | null = null;
  riders.forEach((r, id) => {
    if (id === selfId || r.location.rider_id === selfId) return;
    if (r.markerState !== 'GREY') return;
    const seenAt = extractHlcPhysical(r.location.timestamp_hlc) ?? r.receivedAt;
    const ageS = (now - seenAt) / 1000;
    if (!Number.isFinite(ageS) || ageS > 600) return;
    if (!best || ageS < best.ageS) best = { riderId: id, ageS };
  });
  return best;
}

/** Native region events contain [longitude, latitude] corners. */
export function regionBounds(corners: unknown) {
  if (!Array.isArray(corners) || corners.length < 2) return null;
  let west = 180, east = -180, south = 90, north = -90;
  for (const point of corners) {
    if (!Array.isArray(point)) return null;
    const [lng, lat] = point;
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return west < east && south < north && east - west <= 180 ? { west, east, south, north } : null;
}
