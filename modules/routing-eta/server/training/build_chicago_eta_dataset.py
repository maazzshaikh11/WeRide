#!/usr/bin/env python3
"""
Build a REAL ETA training set from Chicago taxi trips (open data).

Source: City of Chicago — Taxi Trips (2024-), dataset 94nw-re7c, Socrata open
data portal (public domain, no key required):
  https://data.cityofchicago.org/Transportation/Taxi-Trips-2026/94nw-re7c

Raw input : chicago_taxi_multi.csv  (columns include trip_start_timestamp,
            trip_seconds, trip_miles — real metered duration & distance)
Output    : real_routes_df.csv with the model's EXACT feature contract:
            distance_km, turn_count, hour_of_day, day_of_week,
            hazard_count, avg_speed_limit, eta_minutes

Honest feature notes (no real source in this dataset — documented, not faked):
  - turn_count     -> not derivable (no route geometry); set to 0. A constant
                      feature cannot be split on, so the model simply ignores it.
  - hazard_count   -> no source; 0.
  - avg_speed_limit-> no source; 40 (same fallback the server uses).
The real signal the model can learn is distance + time-of-day + day-of-week ->
observed travel time.

day_of_week uses the SAME convention the Node server sends at inference
(JS Date.getDay(): Sunday=0 ... Saturday=6), NOT Python's weekday().
"""

import csv
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path

INPUT = Path('chicago_taxi_multi.csv')
OUTPUT = Path('real_routes_df.csv')

# --- Download (public Socrata open data; no API key) -------------------------
SOCRATA = 'https://data.cityofchicago.org/resource/94nw-re7c.csv'
MONTHS = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05',
          '2026-06', '2026-07', '2026-08', '2026-09']
ROWS_PER_MONTH = 6000

MI_PER_KM = 0.621371
KM_PER_MI = 1.609344


def _fetch_month(ym: str, limit: int) -> str:
    y, m = ym.split('-')
    nxt = f'{int(y) + (1 if m == "12" else 0):04d}-{1 if m == "12" else int(m) + 1:02d}-01'
    params = {
        '$limit': str(limit),
        '$order': 'trip_id',  # hash order spreads the sample across the month
        '$where': (
            f"trip_start_timestamp >= '{ym}-01T00:00:00' AND "
            f"trip_start_timestamp < '{nxt}T00:00:00' AND "
            "trip_seconds::number between 180 and 7200 AND "
            "trip_miles::number between 0.3 and 100"
        ),
    }
    url = f'{SOCRATA}?{urllib.parse.urlencode(params)}'
    with urllib.request.urlopen(url, timeout=90) as resp:
        return resp.read().decode('utf-8')


def download_raw():
    """Download the monthly sample into INPUT (only if absent)."""
    if INPUT.exists():
        return
    print(f'Downloading Chicago taxi trips -> {INPUT} (this is the real source)...')
    header = None
    with open(INPUT, 'w', newline='') as f:
        for ym in MONTHS:
            body = _fetch_month(ym, ROWS_PER_MONTH).splitlines()
            if not body:
                continue
            if header is None:
                header = body[0]
                f.write(header + '\n')
            f.writelines(line + '\n' for line in body[1:])
            print(f'  {ym}: {len(body) - 1} rows')

# Trip sanity bounds (already partly enforced at download time).
MIN_MIN = 3.0        # 3 minutes
MAX_MIN = 120.0      # 2 hours
MIN_KM = 0.5
MAX_KM = 100.0
MIN_SPEED = 3.0      # km/h — drop crawl/idle artifacts
MAX_SPEED = 100.0    # km/h — drop implausible/teleport rows


def js_day_of_week(dt: datetime) -> int:
    """JS Date.getDay(): Sunday=0 ... Saturday=6 (matches eta_model.js inference)."""
    return (dt.weekday() + 1) % 7


def main():
    download_raw()
    if not INPUT.exists():
        raise SystemExit(f'[ERROR] {INPUT} not found. Download it first.')

    rows = []
    skipped = 0
    with open(INPUT, newline='') as f:
        for r in csv.DictReader(f):
            try:
                ts = r.get('trip_start_timestamp') or ''
                secs = float(r.get('trip_seconds') or 'nan')
                miles = float(r.get('trip_miles') or 'nan')
            except (ValueError, TypeError):
                skipped += 1
                continue
            if ts == '' or secs != secs or miles != miles:
                skipped += 1
                continue

            dt = datetime.fromisoformat(ts)
            duration_min = secs / 60.0
            distance_km = miles * KM_PER_MI

            if not (MIN_MIN <= duration_min <= MAX_MIN):
                skipped += 1
                continue
            if not (MIN_KM <= distance_km <= MAX_KM):
                skipped += 1
                continue
            speed_kmh = distance_km / (duration_min / 60.0)
            if not (MIN_SPEED <= speed_kmh <= MAX_SPEED):
                skipped += 1
                continue

            rows.append({
                'distance_km': round(distance_km, 3),
                'turn_count': 0,  # no route geometry in this dataset (see header)
                'hour_of_day': dt.hour,
                'day_of_week': js_day_of_week(dt),
                'hazard_count': 0,
                'avg_speed_limit': 40,
                'eta_minutes': round(duration_min, 3),
            })

    with open(OUTPUT, 'w', newline='') as f:
        w = csv.DictWriter(f, fieldnames=[
            'distance_km', 'turn_count', 'hour_of_day', 'day_of_week',
            'hazard_count', 'avg_speed_limit', 'eta_minutes',
        ])
        w.writeheader()
        w.writerows(rows)

    if rows:
        dists = [r['distance_km'] for r in rows]
        etas = [r['eta_minutes'] for r in rows]
        print(f'[OK] {OUTPUT}: {len(rows)} real rows ({skipped} skipped)')
        print(f'     distance_km  min={min(dists):.2f} max={max(dists):.2f}')
        print(f'     eta_minutes  min={min(etas):.2f} max={max(etas):.2f}')
    else:
        raise SystemExit('[ERROR] no valid rows')


if __name__ == '__main__':
    main()
