import joblib
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Feedback, Machine, ModelVersion, Prediction, SensorReading, TrainingHistory
from app.services.preprocessing import extract_feature_vector

MINIMUM_LABELS = 6


def retrain_model_from_feedback(db: Session, user_id: int | None) -> dict:
    feedback_rows = db.query(Feedback).order_by(Feedback.created_at.asc()).all()

    X_list: list[np.ndarray] = []
    y_list: list[int] = []

    for fb in feedback_rows:
        machine = db.query(Machine).filter(Machine.id == fb.machine_id).first()
        if not machine:
            continue

        reading = None
        if fb.prediction_id:
            pred = db.query(Prediction).filter(Prediction.id == fb.prediction_id).first()
            if pred and pred.reading_id:
                reading = db.query(SensorReading).filter(SensorReading.id == pred.reading_id).first()

        if not reading:
            reading = (
                db.query(SensorReading)
                .filter(SensorReading.machine_id == fb.machine_id)
                .order_by(SensorReading.recorded_at.desc())
                .first()
            )

        if not reading:
            continue

        vec = extract_feature_vector(
            {
                "temperature": reading.temperature,
                "vibration": reading.vibration,
                "pressure": reading.pressure,
                "rpm": reading.rpm,
                "current": reading.current,
                "operating_hours": reading.operating_hours,
            },
            machine,
        )
        X_list.append(vec)
        y_list.append(1 if fb.outcome == "actual_failure" else 0)

    if len(X_list) < MINIMUM_LABELS:
        return {
            "success": False,
            "status": "insufficient_data",
            "message": f"Insufficient labelled feedback ({len(X_list)}/{MINIMUM_LABELS} required). Confirm at least {MINIMUM_LABELS} alerts before retraining.",
        }

    confirmed_failures = sum(1 for val in y_list if val == 1)
    false_alarms = len(y_list) - confirmed_failures

    if confirmed_failures < 2 or false_alarms < 2:
        return {
            "success": False,
            "status": "insufficient_data",
            "message": f"Class balance required: need at least 2 confirmed failures (have {confirmed_failures}) and 2 false alarms / non-failures (have {false_alarms}).",
        }

    X = np.vstack(X_list)
    y = np.array(y_list, dtype=np.int64)

    X_train, X_val, y_train, y_val = train_test_split(X, y, test_size=0.3, stratify=y, random_state=42)

    scaler = StandardScaler()
    X_train_s = scaler.fit_transform(X_train)
    X_val_s = scaler.transform(X_val)

    clf = LogisticRegression(C=1.0, max_iter=500, random_state=42)
    clf.fit(X_train_s, y_train)
    y_pred = clf.predict(X_val_s)

    acc = round(float(accuracy_score(y_val, y_pred)), 4)
    prec = round(float(precision_score(y_val, y_pred, zero_division=0)), 4)
    rec = round(float(recall_score(y_val, y_pred, zero_division=0)), 4)
    f1 = round(float(f1_score(y_val, y_pred, zero_division=0)), 4)

    active = db.query(ModelVersion).filter(ModelVersion.is_active.is_(True)).order_by(ModelVersion.id.desc()).first()
    prev_tag = active.version_tag if active else "v1.0-iforest"
    prev_f1 = active.f1_score if active else None

    version_count = db.query(ModelVersion).count()
    candidate_tag = f"v1.{version_count}-hybrid"
    meets_criteria = f1 >= 0.5 and (prev_f1 is None or f1 >= prev_f1 - 0.02)

    reason = (
        f"Candidate {candidate_tag} achieved validation F1 {f1*100:.1f}% (Accuracy {acc*100:.1f}%) and met deployment criteria."
        if meets_criteria
        else f"Candidate {candidate_tag} scored validation F1 {f1*100:.1f}%, below deployment threshold. Retained {prev_tag}."
    )

    if meets_criteria:
        full_scaler = StandardScaler()
        X_full_s = full_scaler.fit_transform(X)
        full_clf = LogisticRegression(C=1.0, max_iter=500, random_state=42)
        full_clf.fit(X_full_s, y)

        artifact_file = settings.MODEL_STORAGE_DIR / f"{candidate_tag}.joblib"
        joblib.dump({"scaler": full_scaler, "classifier": full_clf}, artifact_file)

        db.query(ModelVersion).update({ModelVersion.is_active: False})
        db.add(
            ModelVersion(
                version_tag=candidate_tag,
                algorithm="Isolation Forest + L2 Logistic Classifier (scikit-learn)",
                artifact_path=str(artifact_file),
                is_active=True,
                training_samples=len(X_list),
                accuracy=acc,
                precision_score=prec,
                recall_score=rec,
                f1_score=f1,
                notes=f"Trained on {len(X_list)} confirmed feedback outcomes.",
            )
        )
        db.query(Feedback).update({Feedback.used_in_training: True})

    db.add(
        TrainingHistory(
            triggered_by=user_id,
            previous_version=prev_tag,
            candidate_version=candidate_tag,
            samples_used=len(X_list),
            confirmed_failures=confirmed_failures,
            false_alarms=false_alarms,
            previous_f1=prev_f1,
            candidate_f1=f1,
            candidate_accuracy=acc,
            candidate_precision=prec,
            candidate_recall=rec,
            deployed=meets_criteria,
            decision_reason=reason,
        )
    )
    db.commit()

    return {
        "success": True,
        "status": "deployed" if meets_criteria else "retained_previous",
        "message": reason,
        "training_record": {
            "previous_version": prev_tag,
            "candidate_version": candidate_tag,
            "samples_used": len(X_list),
            "confirmed_failures": confirmed_failures,
            "false_alarms": false_alarms,
            "previous_f1": prev_f1,
            "candidate_f1": f1,
            "candidate_accuracy": acc,
            "candidate_precision": prec,
            "candidate_recall": rec,
            "deployed": meets_criteria,
        },
    }
