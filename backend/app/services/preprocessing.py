from typing import Any
import numpy as np
import pandas as pd
from app.models import Machine


PHYSICAL_BOUNDS = {
    "temperature": (-40.0, 260.0),
    "vibration": (0.0, 50.0),
    "pressure": (0.0, 100.0),
    "rpm": (0.0, 25000.0),
    "current": (0.0, 500.0),
    "operating_hours": (0.0, 200000.0),
}


def preprocess_reading(raw: dict[str, Any], machine: Machine) -> tuple[dict[str, float], bool, list[str]]:
    defaults = {
        "temperature": machine.baseline_temp,
        "vibration": machine.baseline_vibration,
        "pressure": machine.baseline_pressure,
        "rpm": machine.baseline_rpm,
        "current": machine.baseline_current,
        "operating_hours": 1000.0,
    }
    cleaned: dict[str, float] = {}
    was_imputed = False
    warnings: list[str] = []

    for col, (low, high) in PHYSICAL_BOUNDS.items():
        val = raw.get(col)
        if val is None or (isinstance(val, float) and np.isnan(val)):
            cleaned[col] = float(defaults[col])
            was_imputed = True
            warnings.append(f"{col} missing; imputed from machine baseline ({defaults[col]}).")
            continue
        try:
            num = float(val)
        except (TypeError, ValueError):
            cleaned[col] = float(defaults[col])
            was_imputed = True
            warnings.append(f"{col} invalid; imputed from machine baseline ({defaults[col]}).")
            continue

        if not np.isfinite(num):
            cleaned[col] = float(defaults[col])
            was_imputed = True
        elif num < low or num > high:
            cleaned[col] = float(np.clip(num, low, high))
            warnings.append(f"{col} ({num}) clipped to physical range [{low}, {high}].")
        else:
            cleaned[col] = float(num)

    return cleaned, was_imputed, warnings


def extract_feature_vector(reading: dict[str, float], machine: Machine) -> np.ndarray:
    temp_diff = reading["temperature"] - machine.baseline_temp
    vib_ratio = reading["vibration"] / max(0.2, machine.baseline_vibration)
    press_diff = reading["pressure"] - machine.baseline_pressure
    rpm_ratio = reading["rpm"] / max(100.0, machine.baseline_rpm)
    curr_ratio = reading["current"] / max(1.0, machine.baseline_current)
    thermal_vib = (reading["temperature"] * reading["vibration"]) / max(
        1.0, machine.baseline_temp * machine.baseline_vibration
    )
    load_ratio = (reading["current"] * reading["rpm"]) / max(
        100.0, machine.baseline_current * machine.baseline_rpm
    )
    age_factor = min(3.0, reading["operating_hours"] / 5000.0)
    return np.array(
        [temp_diff, vib_ratio, press_diff, rpm_ratio, curr_ratio, thermal_vib, load_ratio, age_factor],
        dtype=np.float64,
    )


def clean_csv_dataframe(df: pd.DataFrame, machine: Machine) -> pd.DataFrame:
    required = ["temperature", "vibration", "pressure", "rpm", "current"]
    df.columns = [str(c).strip().lower() for c in df.columns]
    for col in required:
        if col not in df.columns:
            raise ValueError(f"Missing required column: {col}")
        df[col] = pd.to_numeric(df[col], errors="coerce")

    if "operating_hours" not in df.columns:
        df["operating_hours"] = 1500.0
    else:
        df["operating_hours"] = pd.to_numeric(df["operating_hours"], errors="coerce")

    return df
