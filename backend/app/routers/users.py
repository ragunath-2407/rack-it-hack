import secrets
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.auth import create_access_token, get_current_user, hash_password, verify_password
from app.database import get_db
from app.models import User
from app.schemas import LoginRequest, RegisterRequest, SettingsUpdateRequest

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


def serialize_user(u: User) -> dict:
    return {
        "id": u.id,
        "full_name": u.full_name,
        "email": u.email,
        "role": u.role,
        "organization": u.organization,
        "warning_threshold": u.warning_threshold,
        "critical_threshold": u.critical_threshold,
        "email_notifications": u.email_notifications,
        "in_app_notifications": u.in_app_notifications,
        "is_demo": u.is_demo,
    }


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    user = User(
        full_name=payload.full_name.strip(),
        email=email,
        password_hash=hash_password(payload.password),
        role="engineer",
        organization=(payload.organization or "Industrial Plant Ops").strip(),
        is_demo=False,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id, user.email)
    return {"access_token": token, "token_type": "bearer", "user": serialize_user(user)}


@router.post("/login")
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if not user or user.is_demo or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    token = create_access_token(user.id, user.email)
    return {"access_token": token, "token_type": "bearer", "user": serialize_user(user)}


@router.post("/demo-session")
def demo_session(db: Session = Depends(get_db)):
    demo_email = "evaluator@demo.predictiq.local"
    user = db.query(User).filter(User.email == demo_email, User.is_demo.is_(True)).first()
    if not user:
        user = User(
            full_name="Hackathon Evaluator",
            email=demo_email,
            password_hash=f"locked:{secrets.token_hex(24)}",
            role="evaluator",
            organization="Demo Sandbox Plant",
            is_demo=True,
        )
        db.add(user)
        db.commit()
        db.refresh(user)
    token = create_access_token(user.id, user.email)
    return {"access_token": token, "token_type": "bearer", "user": serialize_user(user), "demo_mode": True}


@router.get("/me")
def me(current_user: User = Depends(get_current_user)):
    return {"user": serialize_user(current_user)}


@router.patch("/settings")
def update_settings(
    payload: SettingsUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.full_name and payload.full_name.strip():
        current_user.full_name = payload.full_name.strip()
    if payload.organization and payload.organization.strip():
        current_user.organization = payload.organization.strip()
    if payload.warning_threshold is not None:
        current_user.warning_threshold = payload.warning_threshold
    if payload.critical_threshold is not None:
        current_user.critical_threshold = max(current_user.warning_threshold + 5, payload.critical_threshold)
    if payload.email_notifications is not None:
        current_user.email_notifications = payload.email_notifications
    if payload.in_app_notifications is not None:
        current_user.in_app_notifications = payload.in_app_notifications

    db.commit()
    db.refresh(current_user)
    return {"user": serialize_user(current_user)}
