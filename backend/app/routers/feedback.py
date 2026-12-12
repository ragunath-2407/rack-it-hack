from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models import Alert, Feedback, Machine, ModelVersion, TrainingHistory, User
from app.schemas import FeedbackCreateRequest
from app.services.model_training import MINIMUM_LABELS, retrain_model_from_feedback

router = APIRouter(prefix="/api/feedback", tags=["Feedback & Retraining"])


@router.get("")
def list_feedback(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(Feedback, Machine, User)
        .join(Machine, Feedback.machine_id == Machine.id)
        .outerjoin(User, Feedback.user_id == User.id)
        .order_by(Feedback.created_at.desc())
        .limit(100)
        .all()
    )

    records = [
        {
            "id": f.id,
            "machine_id": f.machine_id,
            "machine_code": m.machine_code,
            "machine_name": m.name,
            "prediction_id": f.prediction_id,
            "alert_id": f.alert_id,
            "outcome": f.outcome,
            "notes": f.notes,
            "used_in_training": f.used_in_training,
            "submitted_by": u.full_name if u else "System",
            "created_at": f.created_at.isoformat(),
        }
        for f, m, u in rows
    ]

    active_model = db.query(ModelVersion).filter(ModelVersion.is_active.is_(True)).order_by(ModelVersion.id.desc()).first()
    versions = db.query(ModelVersion).order_by(ModelVersion.id.desc()).all()
    history = db.query(TrainingHistory).order_by(TrainingHistory.trained_at.desc()).limit(30).all()

    return {
        "records": records,
        "stats": {
            "total_feedback": len(records),
            "confirmed_failures": sum(1 for r in records if r["outcome"] == "actual_failure"),
            "false_alarms": sum(1 for r in records if r["outcome"] == "false_alarm"),
            "no_failure_observed": sum(1 for r in records if r["outcome"] == "no_failure"),
        },
        "active_model": (
            {
                "version_tag": active_model.version_tag,
                "algorithm": active_model.algorithm,
                "training_samples": active_model.training_samples,
                "accuracy": active_model.accuracy,
                "precision_score": active_model.precision_score,
                "recall_score": active_model.recall_score,
                "f1_score": active_model.f1_score,
                "notes": active_model.notes,
                "created_at": active_model.created_at.isoformat(),
            }
            if active_model
            else None
        ),
        "model_versions": [
            {
                "id": v.id,
                "version_tag": v.version_tag,
                "algorithm": v.algorithm,
                "is_active": v.is_active,
                "training_samples": v.training_samples,
                "accuracy": v.accuracy,
                "precision_score": v.precision_score,
                "recall_score": v.recall_score,
                "f1_score": v.f1_score,
                "created_at": v.created_at.isoformat(),
            }
            for v in versions
        ],
        "training_history": [
            {
                "id": t.id,
                "previous_version": t.previous_version,
                "candidate_version": t.candidate_version,
                "samples_used": t.samples_used,
                "confirmed_failures": t.confirmed_failures,
                "false_alarms": t.false_alarms,
                "previous_f1": t.previous_f1,
                "candidate_f1": t.candidate_f1,
                "candidate_accuracy": t.candidate_accuracy,
                "candidate_precision": t.candidate_precision,
                "candidate_recall": t.candidate_recall,
                "deployed": t.deployed,
                "decision_reason": t.decision_reason,
                "trained_at": t.trained_at.isoformat(),
            }
            for t in history
        ],
        "minimum_labels_required": MINIMUM_LABELS,
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def submit_feedback(
    payload: FeedbackCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.outcome not in {"actual_failure", "false_alarm", "no_failure"}:
        raise HTTPException(status_code=400, detail="Outcome must be actual_failure, false_alarm, or no_failure.")

    machine = db.query(Machine).filter(Machine.id == payload.machine_id).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found.")

    fb = Feedback(
        machine_id=machine.id,
        prediction_id=payload.prediction_id,
        alert_id=payload.alert_id,
        user_id=current_user.id,
        outcome=payload.outcome,
        notes=(payload.notes or "").strip(),
    )
    db.add(fb)

    if payload.alert_id:
        alert = db.query(Alert).filter(Alert.id == payload.alert_id).first()
        if alert:
            alert.status = "False Alarm" if payload.outcome == "false_alarm" else "Resolved"
            alert.acknowledged_by = current_user.full_name

    if payload.outcome != "actual_failure":
        open_crit = (
            db.query(Alert)
            .filter(
                Alert.machine_id == machine.id,
                Alert.severity == "Critical",
                Alert.status.in_(["New", "Acknowledged"]),
            )
            .count()
        )
        if open_crit == 0:
            machine.health_status = "Healthy"

    db.commit()
    db.refresh(fb)
    return {"feedback": {"id": fb.id, "outcome": fb.outcome, "machine_id": fb.machine_id}}


@router.post("/retrain")
def retrain(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    result = retrain_model_from_feedback(db, current_user.id)
    if result["status"] == "insufficient_data":
        raise HTTPException(status_code=400, detail=result["message"])
    return result
