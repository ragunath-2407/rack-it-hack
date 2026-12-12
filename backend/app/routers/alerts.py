from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models import Alert, Feedback, Machine, User
from app.schemas import AlertStatusUpdateRequest

router = APIRouter(prefix="/api/alerts", tags=["Alerts"])


@router.get("")
def list_alerts(
    severity: Optional[str] = None,
    status: Optional[str] = None,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(Alert, Machine).join(Machine, Alert.machine_id == Machine.id)
    if severity and severity != "All":
        query = query.filter(Alert.severity == severity)
    if status and status != "All":
        query = query.filter(Alert.status == status)
    rows = query.order_by(Alert.created_at.desc()).limit(100).all()

    return {
        "alerts": [
            {
                "id": a.id,
                "alert_code": a.alert_code,
                "machine_id": a.machine_id,
                "machine_code": m.machine_code,
                "machine_name": m.name,
                "location": m.location,
                "prediction_id": a.prediction_id,
                "alert_type": a.alert_type,
                "risk_score": a.risk_score,
                "severity": a.severity,
                "description": a.description,
                "suggested_action": a.suggested_action,
                "status": a.status,
                "acknowledged_by": a.acknowledged_by,
                "created_at": a.created_at.isoformat(),
                "updated_at": a.updated_at.isoformat(),
            }
            for a, m in rows
        ]
    }


@router.patch("/{alert_id}/status")
def update_alert_status(
    alert_id: int,
    payload: AlertStatusUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    allowed = {"New", "Acknowledged", "Resolved", "False Alarm"}
    if payload.status not in allowed:
        raise HTTPException(status_code=400, detail=f"Status must be one of: {', '.join(sorted(allowed))}")

    alert = db.query(Alert).filter(Alert.id == alert_id).first()
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found.")

    alert.status = payload.status
    alert.acknowledged_by = current_user.full_name
    db.commit()

    if payload.status == "False Alarm":
        existing_fb = db.query(Feedback).filter(Feedback.alert_id == alert.id).first()
        if not existing_fb:
            db.add(
                Feedback(
                    machine_id=alert.machine_id,
                    prediction_id=alert.prediction_id,
                    alert_id=alert.id,
                    user_id=current_user.id,
                    outcome="false_alarm",
                    notes=payload.feedback_notes or "Marked as false alarm during alert triage.",
                )
            )
            db.commit()

    machine = db.query(Machine).filter(Machine.id == alert.machine_id).first()
    return {
        "alert": {
            "id": alert.id,
            "alert_code": alert.alert_code,
            "machine_id": alert.machine_id,
            "machine_code": machine.machine_code if machine else "",
            "machine_name": machine.name if machine else "",
            "status": alert.status,
            "acknowledged_by": alert.acknowledged_by,
        }
    }
