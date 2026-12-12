import json
import math
from datetime import datetime, timedelta, timezone
from sqlalchemy.orm import Session

from app.models import Alert, Feedback, Machine, ModelVersion, Prediction, SensorReading, TrainingHistory
from app.services.alert_service import evaluate_and_create_alert
from app.services.prediction import run_prediction


def seed_demo_dataset(db: Session, force_reset: bool = False) -> None:
    if force_reset:
        db.query(Feedback).delete()
        db.query(Alert).delete()
        db.query(Prediction).delete()
        db.query(SensorReading).delete()
        db.query(TrainingHistory).delete()
        db.query(ModelVersion).delete()
        db.query(Machine).delete()
        db.commit()

    if db.query(Machine).count() > 0:
        return

    db.add(
        ModelVersion(
            version_tag="v1.0-iforest",
            algorithm="Isolation Forest + Per-Machine Z-Score Baseline",
            is_active=True,
            training_samples=120,
            notes="Initial unsupervised anomaly detection baseline. Supervised metrics appear once labelled feedback is trained.",
        )
    )
    db.commit()

    demo_specs = [
        ("CNC-M101", "Haas VF-4 Vertical Mill", "CNC Milling Center", "Bay A · Precision Machining", "2024-03-14", 61.5, 1.9, 6.2, 3200.0, 21.4, "warning"),
        ("COMP-R202", "Atlas Copco GA-45 Compressor", "Rotary Screw Compressor", "Bay B · Pneumatic Utility", "2023-11-02", 68.0, 2.3, 8.5, 1780.0, 34.0, "critical"),
        ("PUMP-H305", "Grundfos CR-32 Hydraulic Pump", "Centrifugal Coolant Pump", "Bay A · Coolant Loop", "2025-01-19", 52.0, 1.4, 5.8, 1450.0, 14.2, "healthy"),
        ("TURB-G401", "Siemens SGT-100 Drive Unit", "Industrial Blower Turbine", "Bay C · Thermal Recovery", "2024-07-08", 74.0, 1.7, 4.9, 4200.0, 28.5, "healthy"),
        ("PRESS-S502", "Schuler Servo Stamping Press", "Hydraulic Forming Press", "Bay D · Sheet Fabrication", "2023-08-22", 58.0, 2.6, 12.4, 920.0, 41.0, "healthy"),
    ]

    now = datetime.now(timezone.utc)
    created_machines: list[Machine] = []

    for code, name, m_type, loc, install_date, bt, bv, bp, br, bc, profile in demo_specs:
        m = Machine(
            machine_code=code,
            name=name,
            machine_type=m_type,
            location=loc,
            installation_date=install_date,
            health_status="Healthy",
            latest_risk_score=10.0,
            baseline_temp=bt,
            baseline_vibration=bv,
            baseline_pressure=bp,
            baseline_rpm=br,
            baseline_current=bc,
            is_demo=True,
        )
        db.add(m)
        db.commit()
        db.refresh(m)
        created_machines.append(m)

        last_ts = now
        for i in range(23, -1, -1):
            ts = now - timedelta(hours=i * 2)
            last_ts = ts
            wave = math.sin(i * 0.65)
            drift = (5 - i) if i < 5 else 0

            temp = bt + wave * 1.4
            vib = bv + math.cos(i * 0.5) * 0.12
            press = bp + wave * 0.18
            rpm = br + wave * 28.0
            curr = bc + wave * 0.7

            if profile == "warning" and drift > 0:
                temp += drift * 3.1
                vib += drift * 0.32
                curr += drift * 1.1
            elif profile == "critical" and drift > 0:
                temp += drift * 5.2
                vib += drift * 0.75
                press -= drift * 0.42
                curr += drift * 2.1

            db.add(
                SensorReading(
                    machine_id=m.id,
                    temperature=round(temp, 2),
                    vibration=round(max(0.2, vib), 2),
                    pressure=round(max(0.5, press), 2),
                    rpm=round(max(100.0, rpm), 1),
                    current=round(max(1.0, curr), 2),
                    operating_hours=round(1420.0 + (24 - i) * 2.0, 1),
                    data_source="simulation",
                    recorded_at=ts,
                )
            )
        m.last_reading_at = last_ts
        db.commit()

    for m in created_machines:
        latest = (
            db.query(SensorReading)
            .filter(SensorReading.machine_id == m.id)
            .order_by(SensorReading.recorded_at.desc())
            .first()
        )
        if not latest:
            continue
        reading_dict = {
            "temperature": latest.temperature,
            "vibration": latest.vibration,
            "pressure": latest.pressure,
            "rpm": latest.rpm,
            "current": latest.current,
            "operating_hours": latest.operating_hours,
        }
        pred_out = run_prediction(db, m, reading_dict)
        pred_row = Prediction(
            machine_id=m.id,
            reading_id=latest.id,
            model_version=pred_out["model_version"],
            anomaly_score=pred_out["anomaly_score"],
            is_anomaly=pred_out["is_anomaly"],
            supervised_probability=pred_out["supervised_probability"],
            risk_score=pred_out["risk_score"],
            risk_category=pred_out["risk_category"],
            confidence_note=pred_out["confidence_note"],
            contributing_factors=json.dumps(pred_out["contributing_factors"]),
            recommended_action=pred_out["recommended_action"],
            explanation=pred_out["explanation"],
            data_source="simulation",
            predicted_at=latest.recorded_at,
        )
        db.add(pred_row)
        db.commit()
        db.refresh(pred_row)
        evaluate_and_create_alert(db, m, pred_row.id, reading_dict, pred_out, 30, 75)
