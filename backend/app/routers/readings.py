import io
import json
from datetime import datetime, timezone
from typing import Optional
import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models import Machine, Prediction, SensorReading, User
from app.schemas import CsvUploadRequest, SensorReadingCreateRequest
from app.services.alert_service import evaluate_and_create_alert
from app.services.prediction import run_prediction
from app.services.preprocessing import clean_csv_dataframe, preprocess_reading

router = APIRouter(prefix="/api/readings", tags=["Sensor Readings"])


@router.get("/template-csv")
def download_template():
    csv_body = (
        "temperature,vibration,pressure,rpm,current,operating_hours,recorded_at\n"
        "62.4,2.05,6.3,1820,19.1,1485.0,2026-12-10T08:00:00Z\n"
        "64.1,2.28,6.2,1845,20.4,1487.0,2026-12-10T10:00:00Z\n"
        "79.8,4.15,5.4,1910,27.6,1489.0,2026-12-10T12:00:00Z\n"
    )
    return Response(
        content=csv_body,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="predictiq_sensor_template.csv"'},
    )


@router.get("")
def list_readings(
    machine_id: Optional[int] = None,
    limit: int = 100,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    limit = min(300, max(10, limit))
    query = db.query(SensorReading, Machine).join(Machine, SensorReading.machine_id == Machine.id)
    if machine_id:
        query = query.filter(SensorReading.machine_id == machine_id)
    rows = query.order_by(SensorReading.recorded_at.desc()).limit(limit).all()

    return {
        "readings": [
            {
                "id": r.id,
                "machine_id": r.machine_id,
                "machine_code": m.machine_code,
                "machine_name": m.name,
                "temperature": r.temperature,
                "vibration": r.vibration,
                "pressure": r.pressure,
                "rpm": r.rpm,
                "current": r.current,
                "operating_hours": r.operating_hours,
                "data_source": r.data_source,
                "was_imputed": r.was_imputed,
                "recorded_at": r.recorded_at.isoformat(),
            }
            for r, m in rows
        ]
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_reading(
    payload: SensorReadingCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    machine = db.query(Machine).filter(Machine.id == payload.machine_id).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Target machine not found.")

    cleaned, was_imputed, warnings = preprocess_reading(payload.model_dump(), machine)
    now = datetime.now(timezone.utc)
    source = payload.data_source if payload.data_source in ("simulation", "csv_upload") else "manual"

    reading = SensorReading(
        machine_id=machine.id,
        temperature=cleaned["temperature"],
        vibration=cleaned["vibration"],
        pressure=cleaned["pressure"],
        rpm=cleaned["rpm"],
        current=cleaned["current"],
        operating_hours=cleaned["operating_hours"],
        data_source=source,
        was_imputed=was_imputed,
        recorded_at=now,
    )
    db.add(reading)
    machine.last_reading_at = now
    db.commit()
    db.refresh(reading)

    pred_record = None
    alert_result = None
    if payload.run_prediction:
        pred_out = run_prediction(db, machine, cleaned)
        pred_row = Prediction(
            machine_id=machine.id,
            reading_id=reading.id,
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
            data_source=source,
            predicted_at=now,
        )
        db.add(pred_row)
        db.commit()
        db.refresh(pred_row)
        alert_result = evaluate_and_create_alert(
            db,
            machine,
            pred_row.id,
            cleaned,
            pred_out,
            current_user.warning_threshold,
            current_user.critical_threshold,
        )
        pred_record = {"id": pred_row.id, **pred_out}

    return {
        "reading": {
            "id": reading.id,
            "machine_id": reading.machine_id,
            **cleaned,
            "data_source": source,
            "was_imputed": was_imputed,
            "recorded_at": now.isoformat(),
        },
        "preprocessing_warnings": warnings,
        "prediction": pred_record,
        "alert": alert_result,
    }


@router.post("/upload-csv", status_code=status.HTTP_201_CREATED)
def upload_csv(
    payload: CsvUploadRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    machine = db.query(Machine).filter(Machine.id == payload.machine_id).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Target machine not found.")
    if not payload.csv_content.strip():
        raise HTTPException(status_code=400, detail="CSV content is empty.")

    try:
        raw_df = pd.read_csv(io.StringIO(payload.csv_content))
        df = clean_csv_dataframe(raw_df, machine)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Failed to parse CSV payload.") from exc

    if len(df) == 0:
        raise HTTPException(status_code=400, detail="CSV contains zero data rows.")
    if len(df) > 500:
        raise HTTPException(status_code=400, detail="CSV upload is limited to 500 rows per batch.")

    imported = 0
    imputed = 0
    last_reading = None
    last_reading_obj = None
    now = datetime.now(timezone.utc)
    batch: list[SensorReading] = []

    for row_dict in df.to_dict(orient="records"):
        cleaned, was_imputed, _ = preprocess_reading(row_dict, machine)
        if was_imputed:
            imputed += 1
        sr = SensorReading(
            machine_id=machine.id,
            temperature=cleaned["temperature"],
            vibration=cleaned["vibration"],
            pressure=cleaned["pressure"],
            rpm=cleaned["rpm"],
            current=cleaned["current"],
            operating_hours=cleaned["operating_hours"],
            data_source="csv_upload",
            was_imputed=was_imputed,
            recorded_at=now,
        )
        batch.append(sr)
        imported += 1
        last_reading = cleaned

    if batch:
        db.add_all(batch)
        db.flush()
        last_reading_obj = batch[-1]

    machine.last_reading_at = now
    db.commit()

    alerts_triggered = 0
    latest_pred = None
    if last_reading and last_reading_obj:
        pred_out = run_prediction(db, machine, last_reading)
        pred_row = Prediction(
            machine_id=machine.id,
            reading_id=last_reading_obj.id,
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
            data_source="csv_upload",
            predicted_at=now,
        )
        db.add(pred_row)
        db.commit()
        db.refresh(pred_row)
        alert_res = evaluate_and_create_alert(
            db,
            machine,
            pred_row.id,
            last_reading,
            pred_out,
            current_user.warning_threshold,
            current_user.critical_threshold,
        )
        if alert_res.get("alertCreated"):
            alerts_triggered += 1
        latest_pred = {"id": pred_row.id, **pred_out}

    return {
        "imported_rows": imported,
        "imputed_rows": imputed,
        "alerts_triggered": alerts_triggered,
        "latest_prediction": latest_pred,
    }
