import csv
import io
from typing import Optional
from fastapi import APIRouter, Depends, Response
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models import Alert, Feedback, Machine, ModelVersion, Prediction, SensorReading, TrainingHistory, User

router = APIRouter(prefix="/api/analytics", tags=["Analytics"])


@router.get("/overview")
def analytics_overview(
    machine_id: Optional[int] = None,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    machines = db.query(Machine).order_by(Machine.latest_risk_score.desc()).all()
    recent_alerts = (
        db.query(Alert, Machine)
        .join(Machine, Alert.machine_id == Machine.id)
        .order_by(Alert.created_at.desc())
        .limit(25)
        .all()
    )

    readings_q = db.query(SensorReading, Machine).join(Machine, SensorReading.machine_id == Machine.id)
    if machine_id:
        readings_q = readings_q.filter(SensorReading.machine_id == machine_id)
        readings = readings_q.order_by(SensorReading.recorded_at.asc()).limit(80).all()
    else:
        readings = list(reversed(readings_q.order_by(SensorReading.recorded_at.desc()).limit(80).all()))

    pred_q = db.query(Prediction, Machine).join(Machine, Prediction.machine_id == Machine.id)
    if machine_id:
        pred_q = pred_q.filter(Prediction.machine_id == machine_id)
    pred_trends = pred_q.order_by(Prediction.predicted_at.asc()).limit(60).all()

    alert_stats = (
        db.query(Alert.severity, Alert.status, func.count(Alert.id).label("count"))
        .group_by(Alert.severity, Alert.status)
        .all()
    )

    active_model = db.query(ModelVersion).filter(ModelVersion.is_active.is_(True)).order_by(ModelVersion.id.desc()).first()
    training_history = db.query(TrainingHistory).order_by(TrainingHistory.trained_at.asc()).all()

    return {
        "kpis": {
            "total_machines": len(machines),
            "healthy_machines": sum(1 for m in machines if m.health_status == "Healthy"),
            "warning_machines": sum(1 for m in machines if m.health_status == "Warning"),
            "critical_machines": sum(1 for m in machines if m.health_status == "Critical"),
            "total_predictions": db.query(Prediction).count(),
            "active_alerts": db.query(Alert).filter(Alert.status.in_(["New", "Acknowledged"])).count(),
            "feedback_count": db.query(Feedback).count(),
            "active_model_version": active_model.version_tag if active_model else "v1.0-iforest",
            "active_model_f1": active_model.f1_score if active_model else None,
        },
        "machines": [
            {
                "id": m.id,
                "machine_code": m.machine_code,
                "name": m.name,
                "machine_type": m.machine_type,
                "location": m.location,
                "health_status": m.health_status,
                "latest_risk_score": m.latest_risk_score,
                "last_reading_at": m.last_reading_at.isoformat() if m.last_reading_at else None,
            }
            for m in machines
        ],
        "recent_alerts": [
            {
                "id": a.id,
                "alert_code": a.alert_code,
                "machine_id": a.machine_id,
                "machine_code": m.machine_code,
                "machine_name": m.name,
                "alert_type": a.alert_type,
                "risk_score": a.risk_score,
                "severity": a.severity,
                "status": a.status,
                "created_at": a.created_at.isoformat(),
            }
            for a, m in recent_alerts[:6]
        ],
        "readings_series": [
            {
                "id": r.id,
                "machine_id": r.machine_id,
                "machine_code": m.machine_code,
                "temperature": r.temperature,
                "vibration": r.vibration,
                "pressure": r.pressure,
                "rpm": r.rpm,
                "current": r.current,
                "data_source": r.data_source,
                "recorded_at": r.recorded_at.isoformat(),
            }
            for r, m in readings
        ],
        "prediction_trends": [
            {
                "id": p.id,
                "machine_id": p.machine_id,
                "machine_code": m.machine_code,
                "risk_score": p.risk_score,
                "anomaly_score": p.anomaly_score,
                "is_anomaly": p.is_anomaly,
                "risk_category": p.risk_category,
                "predicted_at": p.predicted_at.isoformat(),
            }
            for p, m in pred_trends
        ],
        "alert_stats": [{"severity": sev, "status": st, "count": cnt} for sev, st, cnt in alert_stats],
        "training_history": [
            {
                "id": t.id,
                "candidate_version": t.candidate_version,
                "candidate_f1": t.candidate_f1,
                "candidate_accuracy": t.candidate_accuracy,
                "deployed": t.deployed,
                "trained_at": t.trained_at.isoformat(),
            }
            for t in training_history
        ],
    }


@router.get("/export-csv")
def export_csv(
    machine_id: Optional[int] = None,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = db.query(Prediction, Machine).join(Machine, Prediction.machine_id == Machine.id)
    if machine_id:
        query = query.filter(Prediction.machine_id == machine_id)
    rows = query.order_by(Prediction.predicted_at.desc()).all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        [
            "prediction_id",
            "machine_code",
            "machine_name",
            "model_version",
            "risk_score",
            "risk_category",
            "anomaly_score",
            "is_anomaly",
            "recommended_action",
            "data_source",
            "predicted_at",
        ]
    )
    for p, m in rows:
        writer.writerow(
            [
                p.id,
                m.machine_code,
                m.name,
                p.model_version,
                p.risk_score,
                p.risk_category,
                p.anomaly_score,
                p.is_anomaly,
                p.recommended_action,
                p.data_source,
                p.predicted_at.isoformat(),
            ]
        )

    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="predictiq_analytics_report.csv"'},
    )
