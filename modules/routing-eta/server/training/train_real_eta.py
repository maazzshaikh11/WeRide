#!/usr/bin/env python3
"""
Train the ETA LightGBM model on REAL travel-time data and evaluate honestly.

Dataset : real_routes_df.csv (built by build_chicago_eta_dataset.py from real
          Chicago taxi trips — observed metered duration & distance).
Output  : eta_model.txt (LightGBM text booster, loadable by sidecar.py)
          real_eta_metrics.json (test metrics + baseline comparisons)

The same six-feature contract is used, so the Node server and sidecar need no
change. turn_count/hazard_count/avg_speed_limit are constants here (no real
source in this dataset); the model thus learns distance + time-of-day +
day-of-week -> real travel time.

Baselines computed on the SAME held-out test rows:
  - heuristic  : the server's fallbackEta formula
  - distance-only: distance / 40 km/h

Usage: python train_real_eta.py
"""

import json
import shutil
from pathlib import Path

import numpy as np
import pandas as pd
import lightgbm as lgb
from sklearn.model_selection import train_test_split
from sklearn.metrics import mean_squared_error, mean_absolute_error, r2_score

FEATURES = ['distance_km', 'turn_count', 'hour_of_day', 'day_of_week', 'hazard_count', 'avg_speed_limit']
TARGET = 'eta_minutes'
INPUT = Path('real_routes_df.csv')
MODEL_OUT = Path('eta_model.txt')
BACKUP = Path('eta_model_synthetic_backup.txt')
METRICS_OUT = Path('real_eta_metrics.json')


def heuristic_eta(distance_km, turn_count, hour_of_day, hazard_count, avg_speed_limit=40.0):
    """Mirror of eta_model.js fallbackEta (peak-hours multiplier + penalties)."""
    base = (distance_km / avg_speed_limit) * 60.0
    peak = 1.1 if hour_of_day in (8, 9, 10, 17, 18, 19) else 1.0
    return max(0.5, (base + turn_count * 1.0 + hazard_count * 0.5) * peak)


def metrics(y_true, y_pred):
    mse = mean_squared_error(y_true, y_pred)
    return {
        'rmse': round(float(np.sqrt(mse)), 3),
        'mae': round(float(mean_absolute_error(y_true, y_pred)), 3),
        'r2': round(float(r2_score(y_true, y_pred)), 4),
        # median absolute percentage error is robust to the long tail
        'medape': round(float(np.median(np.abs((np.asarray(y_true) - np.asarray(y_pred)) / np.maximum(np.asarray(y_true), 0.5))) * 100), 2),
    }


def main():
    if not INPUT.exists():
        raise SystemExit(f'[ERROR] {INPUT} not found. Run build_chicago_eta_dataset.py first.')
    df = pd.read_csv(INPUT)
    print(f'Loaded {len(df)} real rows from {INPUT}')
    print(df.describe().round(2).to_string())

    X = df[FEATURES]
    y = df[TARGET]

    X_train, X_tmp, y_train, y_tmp = train_test_split(X, y, test_size=0.30, random_state=42)
    X_val, X_test, y_val, y_test = train_test_split(X_tmp, y_tmp, test_size=0.50, random_state=42)
    print(f'split -> train={len(X_train)} val={len(X_val)} test={len(X_test)}')

    model = lgb.LGBMRegressor(
        n_estimators=300, learning_rate=0.05, num_leaves=31,
        min_child_samples=20, subsample=0.9, colsample_bytree=0.9,
        verbose=-1, random_state=42,
    )
    model.fit(X_train, y_train)

    val_m = metrics(y_val, model.predict(X_val))
    test_pred = model.predict(X_test)
    test_m = metrics(y_test, test_pred)

    # Baselines on the same test rows.
    heur = np.array([heuristic_eta(r.distance_km, r.turn_count, r.hour_of_day, r.hazard_count, r.avg_speed_limit)
                     for r in X_test.itertuples()])
    distonly = np.array([(r.distance_km / 40.0) * 60.0 for r in X_test.itertuples()])
    heur_m = metrics(y_test, heur)
    dist_m = metrics(y_test, distonly)

    print('\n== Test metrics ==')
    print(f'  model        {test_m}')
    print(f'  heuristic    {heur_m}')
    print(f'  distance-only{dist_m}')
    print(f'\n  val (model)  {val_m}')

    # Sanity check: representative predictions.
    sample = pd.DataFrame([
        {'distance_km': 5, 'turn_count': 0, 'hour_of_day': 14, 'day_of_week': 2, 'hazard_count': 0, 'avg_speed_limit': 40},
        {'distance_km': 15, 'turn_count': 0, 'hour_of_day': 8, 'day_of_week': 1, 'hazard_count': 0, 'avg_speed_limit': 40},
        {'distance_km': 30, 'turn_count': 0, 'hour_of_day': 18, 'day_of_week': 4, 'hazard_count': 0, 'avg_speed_limit': 40},
    ])
    preds = model.predict(sample[FEATURES])
    print('\n== Sanity predictions ==')
    for d, p in zip([5, 15, 30], preds):
        print(f'  {d} km -> {p:.1f} min ({(d / (p / 60)):.1f} km/h)')

    # Persist. Keep the previous (synthetic) model for reference.
    if MODEL_OUT.exists() and not BACKUP.exists():
        shutil.copy(MODEL_OUT, BACKUP)
        print(f'\n[OK] backed up previous model -> {BACKUP}')
    model.booster_.save_model(str(MODEL_OUT))
    print(f'[OK] saved real-data model -> {MODEL_OUT}')

    report = {
        'dataset': 'chicago_taxi_94nw-re7c',
        'rows': int(len(df)),
        'test_metrics_model': test_m,
        'test_metrics_heuristic': heur_m,
        'test_metrics_distance_only': dist_m,
        'val_metrics_model': val_m,
        'model_improves_over_heuristic_mae': test_m['mae'] < heur_m['mae'],
        'note': 'in-distribution real data (Chicago); not the app region. Model is NOT an ensemble.',
    }
    METRICS_OUT.write_text(json.dumps(report, indent=2))
    print(f'[OK] wrote {METRICS_OUT}')


if __name__ == '__main__':
    main()
