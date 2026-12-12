import json
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models import Alert, Machine, Prediction, SensorReading, User
from app.schemas import MachineCreateRequest, MachineUpdateRequest

router = APIRouter(prefix="/api/machines", tags=["Machines"])


def serialize_machine(m: Machine) -> dict:
    return {
        "id": m.id,
        "machine_code": m.machine_code,
        "name": m.name,
        "machine_type": m.machine_type,
        "location": m.location,
        "installation_date": m.installation_date,
        "health_status": m.health_status,
        "latest_risk_score": m.latest_risk_score,
        "baseline_temp": m.baseline_temp,
        "baseline_vibration": m.baseline_vibration,
        "baseline_pressure": m.baseline_pressure,
        "baseline_rpm": m.baseline_rpm,
        "baseline_current": m.baseline_current,
        "last_reading_at": m.last_reading_at.isoformat() if m.last_reading_at else None,
        "is_demo": m.is_demo,
    }


@router.get("")
def list_machines(
    search: Optional[str] = None,
    status_filter: Optional[str] = None,
    status: Optional[str] = None,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(Machine)
    active_status = status or status_filter
    if active_status and active_status != "All":
        query = query.filter(Machine.health_status == active_status)
    if search and search.strip():
        pat = f"%{search.strip()}%"
        query = query.filter(
            or_(
                Machine.name.ilike(pat),
                Machine.machine_code.ilike(pat),
                Machine.location.ilike(pat),
                Machine.machine_type.ilike(pat),
            )
        )
    machines = query.order_by(Machine.latest_risk_score.desc(), Machine.id.asc()).all()
    return {"machines": [serialize_machine(m) for m in machines]}


@router.get("/{machine_id}")
def get_machine(machine_id: int, _: User = Depends(get_current_user), db: Session = Depends(get_db)):
    machine = db.query(Machine).filter(Machine.id == machine_id).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found.")

    readings = (
        db.query(SensorReading)
        .filter(SensorReading.machine_id == machine_id)
        .order_by(SensorReading.recorded_at.desc())
        .limit(60)
        .all()
    )
    preds = (
        db.query(Prediction)
        .filter(Prediction.machine_id == machine_id)
        .order_by(Prediction.predicted_at.desc())
        .limit(20)
        .all()
    )
    alerts = (
        db.query(Alert)
        .filter(Alert.machine_id == machine_id)
        .order_by(Alert.created_at.desc())
        .limit(20)
        .all()
    )

    return {
        "machine": serialize_machine(machine),
        "readings": [
            {
                "id": r.id,
                "machine_id": r.machine_id,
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
            for r in readings
        ],
        "predictions": [
            {
                "id": p.id,
                "machine_id": p.machine_id,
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
                "predicted_at": p.predicted_at.isoformat(),
            }
            for p in preds
        ],
        "alerts": [
            {
                "id": a.id,
                "alert_code": a.alert_code,
                "alert_type": a.alert_type,
                "risk_score": a.risk_score,
                "severity": a.severity,
                "description": a.description,
                "suggested_action": a.suggested_action,
                "status": a.status,
                "created_at": a.created_at.isoformat(),
            }
            for a in alerts
        ],
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_machine(
    payload: MachineCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    code = payload.machine_code.strip().upper()
    if db.query(Machine).filter(Machine.machine_code == code).first():
        raise HTTPException(status_code=409, detail=f"Machine ID {code} already exists.")

    m = Machine(
        machine_code=code,
        name=payload.name.strip(),
        machine_type=payload.machine_type.strip(),
        location=payload.location.strip(),
        installation_date=payload.installation_date.strip(),
        baseline_temp=payload.baseline_temp,
        baseline_vibration=payload.baseline_vibration,
        baseline_pressure=payload.baseline_pressure,
        baseline_rpm=payload.baseline_rpm,
        baseline_current=payload.baseline_current,
        is_demo=False,
        owner_id=current_user.id,
    )
    db.add(m)
    db.commit()
    db.refresh(m)
    return {"machine": serialize_machine(m)}


@router.put("/{machine_id}")
def update_machine(
    machine_id: int,
    payload: MachineUpdateRequest,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    m = db.query(Machine).filter(Machine.id == machine_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Machine not found.")

    for field in [
        "name",
        "machine_type",
        "location",
        "installation_date",
        "baseline_temp",
        "baseline_vibration",
        "baseline_pressure",
        "baseline_rpm",
        "baseline_current",
    ]:
        val = getattr(payload, field)
        if val is not None:
            setattr(m, field, val.strip() if isinstance(val, str) else val)

    db.commit()
    db.refresh(m)
    return {"machine": serialize_machine(m)}


@router.delete("/{machine_id}")
def delete_machine(machine_id: int, _: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m = db.query(Machine).filter(Machine.id == machine_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="Machine not found.")
    db.delete(m)
    db.commit()
    return {"deleted": True, "id": machine_id}
