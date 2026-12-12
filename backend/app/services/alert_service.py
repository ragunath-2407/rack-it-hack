import secrets
from sqlalchemy.orm import Session
from app.models import Alert, Machine


def evaluate_and_create_alert(
    db: Session,
    machine: Machine,
    prediction_id: int,
    reading: dict[str, float],
    prediction: dict,
    warning_threshold: int = 30,
    critical_threshold: int = 75,
) -> dict:
    risk_score = prediction["risk_score"]
    if risk_score >= critical_threshold or prediction["risk_category"] == "Critical Risk":
        health_status = "Critical"
    elif risk_score >= warning_threshold or prediction["is_anomaly"]:
        health_status = "Warning"
    else:
        health_status = "Healthy"

    machine.health_status = health_status
    machine.latest_risk_score = risk_score
    db.commit()

    temp_spike = reading["temperature"] - machine.baseline_temp >= 12.0
    vib_spike = reading["vibration"] / max(0.2, machine.baseline_vibration) >= 1.55

    if not (risk_score >= warning_threshold or prediction["is_anomaly"] or temp_spike or vib_spike):
        return {"alertCreated": False, "healthStatus": health_status}

    if risk_score >= critical_threshold:
        alert_type = "Critical Failure Risk"
    elif risk_score >= 60:
        alert_type = "High Failure Risk"
    elif temp_spike:
        alert_type = "Unusual Temperature"
    elif vib_spike:
        alert_type = "Abnormal Vibration"
    else:
        alert_type = "Unexpected Machine Behaviour"

    severity = (
        "Critical"
        if risk_score >= critical_threshold or prediction["risk_category"] == "Critical Risk"
        else ("High" if risk_score >= 55 else "Warning")
    )

    alert_code = f"ALT-{machine.machine_code}-{secrets.token_hex(2).upper()}"
    alert = Alert(
        alert_code=alert_code,
        machine_id=machine.id,
        prediction_id=prediction_id,
        alert_type=alert_type,
        risk_score=risk_score,
        severity=severity,
        description=prediction["explanation"],
        suggested_action=prediction["recommended_action"],
        status="New",
    )
    db.add(alert)
    db.commit()
    db.refresh(alert)

    return {"alertCreated": True, "alertId": alert.id, "healthStatus": health_status}
