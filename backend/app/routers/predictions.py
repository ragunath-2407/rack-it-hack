import json
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models import Machine, Prediction, SensorReading, User
from app.schemas import RunPredictionRequest
from app.services.alert_service import evaluate_and_create_alert
from app.services.prediction import run_prediction

router = APIRouter(prefix="/api/predictions", tags=["Predictions"])


@router.get("")
def list_predictions(
    machine_id: Optional[int] = None,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(Prediction, Machine).join(Machine, Prediction.machine_id == Machine.id)
    if machine_id:
        query = query.filter(Prediction.machine_id == machine_id)
    rows = query.order_by(Prediction.predicted_at.desc()).limit(60).all()

    return {
        "predictions": [
            {
                "id": p.id,
                "machine_id": p.machine_id,
                "machine_code": m.machine_code,
                "machine_name": m.name,
                "model_version": p.model_version,
                "anomaly_score": p.anomaly_score,
                "is_anomaly": p.is_anomaly,
                "supervised_probability": p.supervised_probability,
                "risk_score": p.risk_score,
                "risk_category": p.risk_category,
                "confidence_note": p.confidence_note,
                "contributing_factors": json.loads(p.contributing_factors or "[]"),
                "recommended_action": p.recommended_action,
                "explanation": p.explanation,
                "data_source": p.data_source,
                "predicted_at": p.predicted_at.isoformat(),
            }
            for p, m in rows
        ]
    }


@router.post("/run", status_code=status.HTTP_201_CREATED)
def trigger_prediction(
    payload: RunPredictionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    machine = db.query(Machine).filter(Machine.id == payload.machine_id).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found.")

    latest = (
        db.query(SensorReading)
        .filter(SensorReading.machine_id == machine.id)
        .order_by(SensorReading.recorded_at.desc())
        .first()
    )
    if not latest:
        raise HTTPException(status_code=400, detail="No sensor readings available for this machine yet.")

    reading_dict = {
        "temperature": latest.temperature,
        "vibration": latest.vibration,
        "pressure": latest.pressure,
        "rpm": latest.rpm,
        "current": latest.current,
        "operating_hours": latest.operating_hours,
    }
    pred_out = run_prediction(db, machine, reading_dict)
    now = datetime.now(timezone.utc)

    pred_row = Prediction(
        machine_id=machine.id,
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
        data_source=latest.data_source,
        predicted_at=now,
    )
    db.add(pred_row)
    db.commit()
    db.refresh(pred_row)

    alert_res = evaluate_and_create_alert(
        db,
        machine,
        pred_row.id,
        reading_dict,
        pred_out,
        current_user.warning_threshold,
        current_user.critical_threshold,
    )

    return {
        "prediction": {
            "id": pred_row.id,
            "machine_id": machine.id,
            "machine_code": machine.machine_code,
            "machine_name": machine.name,
            "predicted_at": now.isoformat(),
            **pred_out,
        },
        "alert": alert_res,
    }
