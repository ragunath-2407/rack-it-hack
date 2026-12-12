from pathlib import Path
from typing import Optional
import joblib
from sqlalchemy.orm import Session

from app.models import Machine, ModelVersion, SensorReading
from app.services.anomaly_detection import compute_anomaly_score
from app.services.preprocessing import extract_feature_vector


def classify_risk_category(score: float) -> str:
    if score >= 80:
        return "Critical Risk"
    if score >= 60:
        return "High Risk"
    if score >= 30:
        return "Medium Risk"
    return "Low Risk"


_MODEL_BUNDLE_CACHE: dict[str, dict] = {}


def _load_model_bundle(version_tag: str, artifact_path: str) -> dict:
    cache_key = f"{version_tag}:{artifact_path}"
    if cache_key not in _MODEL_BUNDLE_CACHE:
        _MODEL_BUNDLE_CACHE[cache_key] = joblib.load(artifact_path)
    return _MODEL_BUNDLE_CACHE[cache_key]


def run_prediction(db: Session, machine: Machine, reading: dict[str, float]) -> dict:
    history = (
        db.query(SensorReading)
        .filter(SensorReading.machine_id == machine.id)
        .order_by(SensorReading.recorded_at.asc())
        .limit(40)
        .all()
    )

    anomaly_score, is_anomaly, factors = compute_anomaly_score(machine, reading, history)
    active_model: Optional[ModelVersion] = (
        db.query(ModelVersion).filter(ModelVersion.is_active.is_(True)).order_by(ModelVersion.id.desc()).first()
    )
    version_tag = active_model.version_tag if active_model else "v1.0-iforest"

    supervised_prob: Optional[float] = None
    if active_model and active_model.artifact_path and Path(active_model.artifact_path).exists():
        bundle = _load_model_bundle(version_tag, active_model.artifact_path)
        vec = extract_feature_vector(reading, machine).reshape(1, -1)
        X_scaled = bundle["scaler"].transform(vec)
        prob = float(bundle["classifier"].predict_proba(X_scaled)[0][1]) * 100.0
        supervised_prob = round(prob, 1)

    max_abs_z = max(abs(f["z_score"]) for f in factors)
    unsupervised_risk = min(100.0, max(2.0, (anomaly_score * 68.0) + min(32.0, max_abs_z * 8.5)))
    risk_score = (
        round(0.45 * unsupervised_risk + 0.55 * supervised_prob, 1)
        if supervised_prob is not None
        else round(unsupervised_risk, 1)
    )
    risk_category = classify_risk_category(risk_score)

    top_factor = factors[0]
    second_factor = factors[1]

    confidence_note = (
        f"Blended Isolation Forest anomaly score ({int(anomaly_score * 100)}%) and supervised failure probability ({supervised_prob:.1f}%) from {version_tag}."
        if supervised_prob is not None
        else f"Derived from Isolation Forest anomaly score ({int(anomaly_score * 100)}%) and per-machine baseline z-scores. Requires >= 6 confirmed labels for supervised calibration."
    )

    if risk_category == "Critical Risk":
        action = f"Immediate inspection recommended: check {top_factor['label'].lower()} and {second_factor['label'].lower()} before next shift."
    elif risk_category == "High Risk":
        action = f"Schedule diagnostic inspection within 24 hours focusing on {top_factor['label'].lower()}."
    elif risk_category == "Medium Risk":
        action = f"Monitor closely over next operating cycle; {top_factor['label'].lower()} is trending away from baseline."
    else:
        action = "Continue standard scheduled monitoring."

    explanation = (
        f"All primary telemetry channels remain within 0.9σ of {machine.machine_code}'s learned operating baseline."
        if max_abs_z < 0.9
        else (
            f"{top_factor['label']} is {top_factor['direction']} at {top_factor['value']} vs. baseline "
            f"{top_factor['baseline']} ({top_factor['z_score']:+.2f}σ), contributing {top_factor['impact_pct']}% "
            f"of the anomaly signal alongside {second_factor['label']} ({second_factor['z_score']:+.2f}σ)."
        )
    )

    return {
        "model_version": version_tag,
        "anomaly_score": anomaly_score,
        "is_anomaly": is_anomaly,
        "supervised_probability": supervised_prob,
        "risk_score": risk_score,
        "risk_category": risk_category,
        "confidence_note": confidence_note,
        "contributing_factors": factors,
        "recommended_action": action,
        "explanation": explanation,
    }
