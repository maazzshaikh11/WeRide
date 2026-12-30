"""ETA baselines, bootstrap intervals and ten-split stability for the paper (Table III, Fig. 4).

Reads the committed Chicago taxi training set and writes nothing.
Usage: python eta_baselines.py   (needs lightgbm, pandas, scikit-learn)
"""
import os
import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.linear_model import LinearRegression
from sklearn.model_selection import train_test_split

HERE = os.path.dirname(os.path.abspath(__file__))
CSV = os.path.join(HERE, "../../../../modules/routing-eta/server/training/real_routes_df.csv")
FEATURES = ["distance_km", "turn_count", "hour_of_day", "day_of_week", "hazard_count", "avg_speed_limit"]
PARAMS = dict(n_estimators=300, learning_rate=0.05, num_leaves=31, min_child_samples=20, subsample=0.9,
              colsample_bytree=0.9, random_state=42, verbose=-1)


def one_hot(d):
    d = d.assign(h=pd.Categorical(d.hour_of_day, categories=range(24)), w=pd.Categorical(d.day_of_week, categories=range(7)))
    return pd.get_dummies(d[["distance_km", "h", "w"]]).astype(float)


def heuristic(d):
    peak = d.hour_of_day.between(8, 10) | d.hour_of_day.between(17, 19)
    return np.maximum(0.5, d.distance_km / d.avg_speed_limit * 60 * np.where(peak, 1.1, 1)).values


def errors(df, seed):
    tr, tmp = train_test_split(df, test_size=0.30, random_state=seed)
    _, te = train_test_split(tmp, test_size=0.50, random_state=seed)
    y = te.eta_minutes.values
    pred = {
        "LightGBM": lgb.LGBMRegressor(**PARAMS).fit(tr[FEATURES], tr.eta_minutes).predict(te[FEATURES]),
        "Linear": LinearRegression().fit(one_hot(tr), tr.eta_minutes).predict(one_hot(te)),
        "Heuristic": heuristic(te),
    }
    return te, {k: np.abs(p - y) for k, p in pred.items()}


def main():
    df = pd.read_csv(CSV)
    te, e = errors(df, 42)
    rng = np.random.default_rng(0)
    idx = rng.integers(0, len(te), (2000, len(te)))
    print("test trips", len(te), {k: round(v.mean(), 3) for k, v in e.items()})
    print("LightGBM MAE 95% CI", np.percentile(e["LightGBM"][idx].mean(1), [2.5, 97.5]).round(3))
    for k in ("Linear", "Heuristic"):
        d = e[k] - e["LightGBM"]
        print(f"gain over {k}", d.mean().round(3), "95% CI", np.percentile(d[idx].mean(1), [2.5, 97.5]).round(3))
    for lo, hi in ((0, 2), (2, 5), (5, 10), (10, 20), (20, 100)):
        m = te.distance_km.between(lo, hi, inclusive="left").values
        print(f"{lo}-{hi} km n={m.sum()}", {k: round(v[m].mean(), 2) for k, v in e.items()})
    runs = pd.DataFrame([{k: v.mean() for k, v in errors(df, s)[1].items()} for s in range(42, 52)])
    print("ten splits\n", runs.agg(["mean", "std"]).round(3))


if __name__ == "__main__":
    main()
