import json
import random
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.config import settings
from app.database import Base, SessionLocal, engine, get_db
from app.models import Alert, Machine, ModelVersion, Prediction, SensorReading, User
from app.routers import alerts, analytics, feedback, machines, predictions, readings, users
from app.schemas import SimulateRequest
from app.services.alert_service import evaluate_and_create_alert
from app.services.demo_seed import seed_demo_dataset
from app.services.prediction import run_prediction


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_demo_dataset(db, force_reset=False)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="AI-powered predictive maintenance backend with scikit-learn Isolation Forest, feedback-driven retraining, and smart alerts.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)

app.include_router(users.router)
app.include_router(machines.router)
app.include_router(readings.router)
app.include_router(predictions.router)
app.include_router(alerts.router)
app.include_router(feedback.router)
app.include_router(analytics.router)


@app.get("/api/health", tags=["Health"])
def health_check(db: Session = Depends(get_db)):
    machine_count = db.query(Machine).count()
    active_model = db.query(ModelVersion).filter(ModelVersion.is_active.is_(True)).order_by(ModelVersion.id.desc()).first()
    return {
        "status": "ok",
        "service": "PredictIQ FastAPI Engine",
        "database": "sqlite" if settings.DATABASE_URL.startswith("sqlite") else "postgresql",
        "machines_registered": machine_count,
        "active_model": active_model.version_tag if active_model else "v1.0-iforest",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/public/preview", tags=["Public"])
def public_preview(db: Session = Depends(get_db)):
    machine_list = db.query(Machine).order_by(Machine.latest_risk_score.desc()).all()
    active_alerts = db.query(Alert).filter(Alert.status.in_(["New", "Acknowledged"])).count()
    total_preds = db.query(Prediction).count()
    active_model = db.query(ModelVersion).filter(ModelVersion.is_active.is_(True)).order_by(ModelVersion.id.desc()).first()

    return {
        "is_demo_preview": True,
        "summary": {
            "total_machines": len(machine_list),
            "healthy": sum(1 for m in machine_list if m.health_status == "Healthy"),
            "warning": sum(1 for m in machine_list if m.health_status == "Warning"),
            "critical": sum(1 for m in machine_list if m.health_status == "Critical"),
            "active_alerts": active_alerts,
            "total_predictions": total_preds,
            "active_model_version": active_model.version_tag if active_model else "v1.0-iforest",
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
                "is_demo": m.is_demo,
            }
            for m in machine_list[:4]
        ],
    }


@app.post("/api/demo/simulate", status_code=status.HTTP_201_CREATED, tags=["Demo"])
def simulate_reading(
    payload: SimulateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    machine = db.query(Machine).filter(Machine.id == payload.machine_id).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found.")

    last_sr = (
        db.query(SensorReading)
        .filter(SensorReading.machine_id == machine.id)
        .order_by(SensorReading.recorded_at.desc())
        .first()
    )
    next_hours = (last_sr.operating_hours if last_sr else 1400.0) + 1.5

    if payload.scenario == "critical_spike":
        sim = {
            "temperature": round(machine.baseline_temp + 24.0 + random.random() * 6.0, 2),
            "vibration": round(machine.baseline_vibration * 2.45 + random.random() * 0.4, 2),
            "pressure": round(max(1.2, machine.baseline_pressure - 1.9), 2),
            "rpm": round(machine.baseline_rpm * 1.14, 1),
            "current": round(machine.baseline_current * 1.48, 2),
            "operating_hours": next_hours,
        }
    elif payload.scenario == "degradation":
        sim = {
            "temperature": round(machine.baseline_temp + 12.0 + random.random() * 3.0, 2),
            "vibration": round(machine.baseline_vibration * 1.62 + random.random() * 0.2, 2),
            "pressure": round(machine.baseline_pressure - 0.65, 2),
            "rpm": round(machine.baseline_rpm + 95.0, 1),
            "current": round(machine.baseline_current * 1.21, 2),
            "operating_hours": next_hours,
        }
    else:
        sim = {
            "temperature": round(machine.baseline_temp + (random.random() - 0.5) * 0.8, 2),
            "vibration": round(max(0.3, machine.baseline_vibration + (random.random() - 0.5) * 0.15), 2),
            "pressure": round(max(1.0, machine.baseline_pressure + (random.random() - 0.5) * 0.2), 2),
            "rpm": round(machine.baseline_rpm + (random.random() - 0.5) * 25.0, 1),
            "current": round(max(1.0, machine.baseline_current + (random.random() - 0.5) * 0.7), 2),
            "operating_hours": next_hours,
        }

    now = datetime.now(timezone.utc)
    sr = SensorReading(
        machine_id=machine.id,
        **sim,
        data_source="simulation",
        was_imputed=False,
        recorded_at=now,
    )
    db.add(sr)
    machine.last_reading_at = now
    db.commit()
    db.refresh(sr)

    pred_out = run_prediction(db, machine, sim)
    pred_row = Prediction(
        machine_id=machine.id,
        reading_id=sr.id,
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
        predicted_at=now,
    )
    db.add(pred_row)
    db.commit()
    db.refresh(pred_row)

    alert_res = evaluate_and_create_alert(
        db,
        machine,
        pred_row.id,
        sim,
        pred_out,
        current_user.warning_threshold,
        current_user.critical_threshold,
    )

    return {
        "scenario": payload.scenario,
        "reading": {"id": sr.id, "machine_id": machine.id, **sim, "data_source": "simulation", "recorded_at": now.isoformat()},
        "prediction": {"id": pred_row.id, **pred_out},
        "alert": alert_res,
    }


@app.post("/api/demo/reset", tags=["Demo"])
def reset_demo(_: User = Depends(get_current_user), db: Session = Depends(get_db)):
    seed_demo_dataset(db, force_reset=True)
    return {"reset": True, "message": "Demo simulation dataset has been restored to its initial state."}
