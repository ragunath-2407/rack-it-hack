from typing import Optional
from pydantic import BaseModel, EmailStr, Field


class RegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    organization: Optional[str] = "Industrial Plant Ops"


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1)


class SettingsUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    organization: Optional[str] = None
    warning_threshold: Optional[int] = Field(default=None, ge=10, le=90)
    critical_threshold: Optional[int] = Field(default=None, ge=20, le=99)
    email_notifications: Optional[bool] = None
    in_app_notifications: Optional[bool] = None


class MachineCreateRequest(BaseModel):
    machine_code: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=2, max_length=140)
    machine_type: str = Field(min_length=2, max_length=100)
    location: str = Field(min_length=2, max_length=140)
    installation_date: str
    baseline_temp: float = 60.0
    baseline_vibration: float = 2.0
    baseline_pressure: float = 6.0
    baseline_rpm: float = 1800.0
    baseline_current: float = 20.0


class MachineUpdateRequest(BaseModel):
    name: Optional[str] = None
    machine_type: Optional[str] = None
    location: Optional[str] = None
    installation_date: Optional[str] = None
    baseline_temp: Optional[float] = None
    baseline_vibration: Optional[float] = None
    baseline_pressure: Optional[float] = None
    baseline_rpm: Optional[float] = None
    baseline_current: Optional[float] = None


class SensorReadingCreateRequest(BaseModel):
    machine_id: int
    temperature: Optional[float] = None
    vibration: Optional[float] = None
    pressure: Optional[float] = None
    rpm: Optional[float] = None
    current: Optional[float] = None
    operating_hours: Optional[float] = 1000.0
    data_source: str = "manual"
    run_prediction: bool = True


class CsvUploadRequest(BaseModel):
    machine_id: int
    csv_content: str


class RunPredictionRequest(BaseModel):
    machine_id: int


class AlertStatusUpdateRequest(BaseModel):
    status: str
    feedback_notes: Optional[str] = None


class FeedbackCreateRequest(BaseModel):
    machine_id: int
    prediction_id: Optional[int] = None
    alert_id: Optional[int] = None
    outcome: str
    notes: Optional[str] = ""


class SimulateRequest(BaseModel):
    machine_id: int
    scenario: str = "degradation"
