# train_models.py
"""
Train LinearRegression, DecisionTreeRegressor, RandomForestRegressor
on a CSV dataset and save models + metadata.

Usage:
  python train_models.py --data data/crop_yield.csv --outdir models
"""
import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import LinearRegression
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.tree import DecisionTreeRegressor
from sklearn.metrics import mean_squared_error, mean_absolute_error, r2_score
import joblib

def evaluate_model(y_true, y_pred):
    # Compute MSE then RMSE in a compatible way across sklearn versions
    try:
        # newer sklearn supports squared=False
        rmse = mean_squared_error(y_true, y_pred, squared=False)
    except TypeError:
        # older sklearn - compute sqrt of MSE manually
        mse = mean_squared_error(y_true, y_pred)
        import math
        rmse = math.sqrt(mse)

    mae = mean_absolute_error(y_true, y_pred)
    r2 = r2_score(y_true, y_pred)
    return {"rmse": float(rmse), "mae": float(mae), "r2": float(r2)}


def main(args):
    data_path = Path(args.data)
    if not data_path.exists():
        raise FileNotFoundError(f"Data file not found: {data_path}")

    df = pd.read_csv(data_path)
    if 'yield' not in df.columns:
        raise RuntimeError("CSV must contain 'yield' column (target).")

    numeric_features = ['temperature','rainfall','humidity',
                        'soil_ph','soil_organic_carbon',
                        'clay_percentage','sand_percentage','silt_percentage']
    categorical_features = ['soil_type','fertilizer','crop_type']

    # Basic cleaning
    df = df.dropna(subset=['yield'])
    for col in numeric_features:
        df[col] = df[col].fillna(df[col].median())

    for col in categorical_features:
        df[col] = df[col].fillna('unknown')

    X = df[numeric_features + categorical_features]
    y = df['yield']

    X_train, X_val, y_train, y_val = train_test_split(X, y, test_size=0.20, random_state=42)

    # In recent scikit-learn versions the `sparse` parameter was replaced
    # by `sparse_output`. Use `sparse_output=False` to get a dense array.
    preprocessor = ColumnTransformer([
        ('num', StandardScaler(), numeric_features),
        ('cat', OneHotEncoder(sparse_output=False, handle_unknown='ignore'), categorical_features),
    ])

    models = {
        'linear_regression': Pipeline([('pre', preprocessor), ('model', LinearRegression())]),
        'decision_tree': Pipeline([('pre', preprocessor), ('model', DecisionTreeRegressor(random_state=42))]),
        'random_forest': Pipeline([('pre', preprocessor), ('model', RandomForestRegressor(n_estimators=200, random_state=42, n_jobs=-1))]),
    }

    results = {}
    outdir = Path(args.outdir)
    outdir.mkdir(parents=True, exist_ok=True)

    for name, pipeline in models.items():
        print(f"Training {name} ...")
        pipeline.fit(X_train, y_train)
        y_pred = pipeline.predict(X_val)
        metrics = evaluate_model(y_val, y_pred)
        print(f"  {name} metrics: RMSE={metrics['rmse']:.2f}, MAE={metrics['mae']:.2f}, R2={metrics['r2']:.3f}")
        joblib.dump(pipeline, outdir / f"{name}.joblib")
        results[name] = metrics

    best = min(results.items(), key=lambda kv: kv[1]['rmse'])[0]
    print("Best model by RMSE:", best)

    meta = {
        "best_model": best,
        "results": results,
        "numeric_features": numeric_features,
        "categorical_features": categorical_features,
    }
    with open(outdir / "model_info.json", "w") as f:
        json.dump(meta, f, indent=2)

    print("Saved models and model_info.json to", outdir)

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--data", required=True, help="CSV file path")
    p.add_argument("--outdir", default="models", help="Output directory for saved models")
    args = p.parse_args()
    main(args)
