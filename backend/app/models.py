from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import relationship
from app.database import Base


def utcnow():
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    full_name = Column(String(120), nullable=False)
    email = Column(String(180), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(40), nullable=False, default="engineer")
    organization = Column(String(160), default="Synergy-X Industrial Lab")
    warning_threshold = Column(Integer, nullable=False, default=30)
    critical_threshold = Column(Integer, nullable=False, default=75)
    email_notifications = Column(Boolean, nullable=False, default=False)
    in_app_notifications = Column(Boolean, nullable=False, default=True)
    is_demo = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Machine(Base):
    __tablename__ = "machines"

    id = Column(Integer, primary_key=True, index=True)
    machine_code = Column(String(40), unique=True, index=True, nullable=False)
    name = Column(String(140), nullable=False)
    machine_type = Column(String(100), nullable=False)
    location = Column(String(140), nullable=False)
    installation_date = Column(String(30), nullable=False)
    health_status = Column(String(24), nullable=False, default="Healthy")
    latest_risk_score = Column(Float, nullable=False, default=10.0)
    baseline_temp = Column(Float, nullable=False, default=62.0)
    baseline_vibration = Column(Float, nullable=False, default=2.0)
    baseline_pressure = Column(Float, nullable=False, default=6.2)
    baseline_rpm = Column(Float, nullable=False, default=1800.0)
    baseline_current = Column(Float, nullable=False, default=20.0)
    last_reading_at = Column(DateTime(timezone=True), nullable=True)
    is_demo = Column(Boolean, nullable=False, default=True)
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    readings = relationship("SensorReading", back_populates="machine", cascade="all, delete-orphan")
    predictions = relationship("Prediction", back_populates="machine", cascade="all, delete-orphan")
    alerts = relationship("Alert", back_populates="machine", cascade="all, delete-orphan")


class SensorReading(Base):
    __tablename__ = "sensor_readings"

    id = Column(Integer, primary_key=True, index=True)
    machine_id = Column(Integer, ForeignKey("machines.id", ondelete="CASCADE"), nullable=False)
    temperature = Column(Float, nullable=False)
    vibration = Column(Float, nullable=False)
    pressure = Column(Float, nullable=False)
    rpm = Column(Float, nullable=False)
    current = Column(Float, nullable=False)
    operating_hours = Column(Float, nullable=False)
    data_source = Column(String(32), nullable=False, default="manual")
    was_imputed = Column(Boolean, nullable=False, default=False)
    recorded_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    machine = relationship("Machine", back_populates="readings")
    __table_args__ = (Index("idx_py_readings_machine_time", "machine_id", "recorded_at"),)


class ModelVersion(Base):
    __tablename__ = "model_versions"

    id = Column(Integer, primary_key=True, index=True)
    version_tag = Column(String(64), unique=True, nullable=False)
    algorithm = Column(String(120), nullable=False)
    artifact_path = Column(String(255), nullable=True)
    is_active = Column(Boolean, nullable=False, default=False)
    training_samples = Column(Integer, nullable=False, default=0)
    accuracy = Column(Float, nullable=True)
    precision_score = Column(Float, nullable=True)
    recall_score = Column(Float, nullable=True)
    f1_score = Column(Float, nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Prediction(Base):
    __tablename__ = "predictions"

    id = Column(Integer, primary_key=True, index=True)
    machine_id = Column(Integer, ForeignKey("machines.id", ondelete="CASCADE"), nullable=False)
    reading_id = Column(Integer, ForeignKey("sensor_readings.id", ondelete="SET NULL"), nullable=True)
    model_version = Column(String(64), nullable=False)
    anomaly_score = Column(Float, nullable=False)
    is_anomaly = Column(Boolean, nullable=False, default=False)
    supervised_probability = Column(Float, nullable=True)
    risk_score = Column(Float, nullable=False)
    risk_category = Column(String(32), nullable=False)
    confidence_note = Column(Text, nullable=False)
    contributing_factors = Column(Text, nullable=False)
    recommended_action = Column(Text, nullable=False)
    explanation = Column(Text, nullable=False)
    data_source = Column(String(32), nullable=False, default="manual")
    predicted_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    machine = relationship("Machine", back_populates="predictions")
    __table_args__ = (Index("idx_py_predictions_machine_time", "machine_id", "predicted_at"),)


class Alert(Base):
    __tablename__ = "alerts"

    id = Column(Integer, primary_key=True, index=True)
    alert_code = Column(String(48), unique=True, nullable=False)
    machine_id = Column(Integer, ForeignKey("machines.id", ondelete="CASCADE"), nullable=False)
    prediction_id = Column(Integer, ForeignKey("predictions.id", ondelete="SET NULL"), nullable=True)
    alert_type = Column(String(64), nullable=False)
    risk_score = Column(Float, nullable=False)
    severity = Column(String(24), nullable=False)
    description = Column(Text, nullable=False)
    suggested_action = Column(Text, nullable=False)
    status = Column(String(24), nullable=False, default="New")
    acknowledged_by = Column(String(120), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    machine = relationship("Machine", back_populates="alerts")
    __table_args__ = (Index("idx_py_alerts_status_severity", "status", "severity"),)


class Feedback(Base):
    __tablename__ = "feedback"

    id = Column(Integer, primary_key=True, index=True)
    machine_id = Column(Integer, ForeignKey("machines.id", ondelete="CASCADE"), nullable=False)
    prediction_id = Column(Integer, ForeignKey("predictions.id", ondelete="SET NULL"), nullable=True)
    alert_id = Column(Integer, ForeignKey("alerts.id", ondelete="SET NULL"), nullable=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    outcome = Column(String(32), nullable=False)
    notes = Column(Text, nullable=True)
    used_in_training = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class TrainingHistory(Base):
    __tablename__ = "training_history"

    id = Column(Integer, primary_key=True, index=True)
    triggered_by = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    previous_version = Column(String(64), nullable=True)
    candidate_version = Column(String(64), nullable=False)
    samples_used = Column(Integer, nullable=False)
    confirmed_failures = Column(Integer, nullable=False)
    false_alarms = Column(Integer, nullable=False)
    previous_f1 = Column(Float, nullable=True)
    candidate_f1 = Column(Float, nullable=True)
    candidate_accuracy = Column(Float, nullable=True)
    candidate_precision = Column(Float, nullable=True)
    candidate_recall = Column(Float, nullable=True)
    deployed = Column(Boolean, nullable=False, default=False)
    decision_reason = Column(Text, nullable=False)
    trained_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
