import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.preprocessing import StandardScaler

from app.models import Machine, SensorReading
from app.services.preprocessing import extract_feature_vector


def compute_anomaly_score(
    machine: Machine,
    reading: dict[str, float],
    history: list[SensorReading],
) -> tuple[float, bool, list[dict]]:
    baseline_slice = history[:40] if len(history) >= 8 else []

    if len(baseline_slice) >= 4:
        X_hist = np.vstack(
            [
                extract_feature_vector(
                    {
                        "temperature": r.temperature,
                        "vibration": r.vibration,
                        "pressure": r.pressure,
                        "rpm": r.rpm,
                        "current": r.current,
                        "operating_hours": r.operating_hours,
                    },
                    machine,
                )
                for r in baseline_slice
            ]
        )
        scaler = StandardScaler()
        X_scaled = scaler.fit_transform(X_hist)
        iso = IsolationForest(n_estimators=100, contamination=0.08, random_state=42)
        iso.fit(X_scaled)
        target_vec = scaler.transform(extract_feature_vector(reading, machine).reshape(1, -1))
        # decision_function > 0 means normal; < 0 means anomalous
        raw_df = float(iso.decision_function(target_vec)[0])
        iforest_score = float(np.clip(0.5 - raw_df * 1.4, 0.02, 0.99))
    else:
        iforest_score = 0.42

    specs = [
        ("temperature", "Temperature (°C)", reading["temperature"], machine.baseline_temp, 3.5),
        ("vibration", "Vibration (mm/s)", reading["vibration"], machine.baseline_vibration, 0.35),
        ("pressure", "Pressure (bar)", reading["pressure"], machine.baseline_pressure, 0.45),
        ("rpm", "Rotational Speed (RPM)", reading["rpm"], machine.baseline_rpm, 110.0),
        ("current", "Motor Current (A)", reading["current"], machine.baseline_current, 1.8),
    ]

    factors: list[dict] = []
    for key, label, val, base, std_floor in specs:
        if baseline_slice:
            hist_vals = np.array([getattr(r, key) for r in baseline_slice], dtype=np.float64)
            std = max(std_floor, float(np.std(hist_vals)))
        else:
            std = std_floor
        z = (val - base) / std
        abs_z = abs(z)
        direction = "nominal" if abs_z < 0.8 else ("elevated" if z > 0 else "dropped")
        factors.append(
            {
                "feature": key,
                "label": label,
                "value": round(val, 2),
                "baseline": round(base, 2),
                "z_score": round(z, 2),
                "impact_pct": 0.0,
                "direction": direction,
            }
        )

    total_abs_z = sum(abs(f["z_score"]) for f in factors) or 1.0
    for f in factors:
        f["impact_pct"] = round((abs(f["z_score"]) / total_abs_z) * 100.0, 1)
    factors.sort(key=lambda item: abs(item["z_score"]), reverse=True)

    rms_z = float(np.sqrt(np.mean([f["z_score"] ** 2 for f in factors])))
    max_abs_z = max(abs(f["z_score"]) for f in factors)
    deviation_score = min(1.0, rms_z / 4.2)

    anomaly_score = round(float(np.clip(0.45 * iforest_score + 0.55 * deviation_score, 0.04, 0.99)), 3)
    is_anomaly = bool(anomaly_score >= 0.58 or max_abs_z >= 2.3)

    return anomaly_score, is_anomaly, factors
