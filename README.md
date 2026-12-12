# PredictIQ — Predict Before It Breaks

**Theme:** Open Innovation  
**Team Name:** Synergy-X  
**Team Leader:** Praveen G  
**Team Members:** Ragunath M, Pranesh Y, Prithiv S

---

## 1. Project Overview

PredictIQ is an AI-powered predictive maintenance platform built for small factories, workshops, and engineering laboratories. It learns the normal operating behavior of each individual machine, detects subtle multi-sensor anomalies, calculates calibrated failure risk scores, raises actionable alerts, and continuously improves through confirmed technician feedback.

### Problem Statement
Small industries frequently repair machinery only after failure occurs, or rely on rigid calendar maintenance and static single-sensor thresholds that:
- Miss early multi-variable degradation signals.
- Generate excessive false alarms across diverse equipment.
- Increase maintenance costs and unexpected downtime.
- Lack machine-specific baseline learning.

### Proposed Solution
PredictIQ provides a hardware-agnostic predictive maintenance pipeline:
**Collect → Clean → Predict → Alert → Confirm → Retrain → Predict**

---

## 2. Key Features

- **Landing Page & Live Demo Preview:** Industrial AI overview with clearly labelled simulated fleet telemetry.
- **Authentication & Security:** Account registration and login with salted password hashing (`scrypt` in Node / `bcrypt` in FastAPI), signed Bearer tokens, protected routes, plus a one-click **Demo Sandbox** session for hackathon judges.
- **Interactive Dashboard:** 7 real-time KPIs, temperature/pressure/risk charts, machine-wise risk table, recent alerts, activity log, and live demo simulation triggers.
- **Machine Management (CRUD):** Add, edit, delete (with confirmation), search, and filter machines with per-machine operating baselines.
- **Sensor Data Monitoring & CSV Upload:** Manual sensor logging, CSV batch ingestion (up to 500 rows), downloadable CSV template, range clipping, and baseline missing-value imputation.
- **AI Prediction Engine:** Isolation Forest anomaly detection + per-machine baseline z-scores + feature attribution + gated L2 supervised classifier calibration.
- **Smart Alert System:** Severity-filtered alerts (`New`, `Acknowledged`, `Resolved`, `False Alarm`) with root-cause descriptions and recommended actions.
- **Self-Learning Feedback System:** Records technician confirmations (`actual_failure`, `false_alarm`, `no_failure`), requires balanced labelled data (`>= 6` labels, `>= 2` per class), evaluates candidate models on a holdout split, and promotes a new model version only if validation criteria pass.
- **Analytics & CSV Export:** Machine-wise comparisons, risk & anomaly trends, alert breakdowns, model evaluation history, and CSV report downloads.

---

## 3. Architecture & Folder Structure

PredictIQ ships with:
1. **Integrated Full-Stack Preview Runtime (`server.ts` + `server/` + `src/`):** Express + SQLite (`node:sqlite`) + TypeScript ML engine + Vite React frontend running seamlessly on port `3000`.
2. **Standalone Python FastAPI + scikit-learn Backend (`backend/`):** Production-ready FastAPI, SQLAlchemy, Pandas, NumPy, and scikit-learn backend designed for Render deployment alongside a Netlify-hosted frontend (`VITE_API_URL`).

```text
├── server.ts                  # Integrated Express API + Vite runtime server (Port 3000)
├── server/                    # Integrated SQLite DB, auth, ML engine, and tests
├── src/                       # React + TypeScript + Tailwind + Recharts frontend
│   ├── components/
│   ├── context/
│   ├── layouts/
│   ├── pages/
│   ├── services/
│   └── types/
├── backend/                   # Standalone Python FastAPI + scikit-learn backend
│   ├── app/
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── database.py
│   │   ├── models.py
│   │   ├── schemas.py
│   │   ├── auth.py
│   │   ├── routers/
│   │   └── services/
│   ├── tests/test_api.py
│   ├── requirements.txt
│   ├── render.yaml
│   └── .env.example
├── netlify.toml               # Netlify SPA redirect & build config
└── .env.example
```

---

## 4. Database Schema (SQLite / Migration-Ready for PostgreSQL)

8 relational tables with primary keys, foreign keys, timestamps, and indexes:
1. `users`
2. `machines`
3. `sensor_readings`
4. `predictions`
5. `alerts`
6. `feedback`
7. `model_versions`
8. `training_history`

---

## 5. Local Setup & Running

### Option A: Integrated Full-Stack Server (Node + SQLite + React)
```bash
npm install
cp .env.example .env
npm run dev
```
Open `http://localhost:3000`.

### Option B: Python FastAPI Backend + React Frontend
1. Start FastAPI backend:
```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --port 8000
```
Swagger docs: `http://localhost:8000/docs`.

2. Start React frontend pointing to FastAPI:
```bash
VITE_API_URL=http://localhost:8000 npm run build
npm run preview
```

---

## 6. Hackathon Judge Live Demo Walkthrough

1. Open the PredictIQ landing page and click **Explore Dashboard** (or **Enter Demo Sandbox Workspace** on `/login`).
2. Inspect the 5 pre-seeded simulated industrial assets (`CNC-M101`, `COMP-R202`, `PUMP-H305`, `TURB-G401`, `PRESS-S502`).
3. Click **Simulate Drift** or **Simulate Critical Spike** in the Dashboard Simulator bar to ingest simulated sensor readings into SQLite and trigger ML scoring.
4. Open **Machines -> Inspect** on any asset to view contributing sensor deviations (`z-scores`) and run a fresh prediction.
5. Open **Sensor Data** to download the CSV template, upload a CSV batch, or test missing-value imputation.
6. Open **Smart Alerts** to acknowledge, resolve as a confirmed failure, or mark an alert as a false alarm.
7. Open **Self-Learning ML**, verify saved feedback labels (collect at least 6 balanced labels: 2+ failures and 2+ false alarms/non-failures), and click **Retrain Model** to observe validation metrics and candidate model promotion (`v1.1-hybrid`).
8. Visit **Analytics & Reports** to compare fleet risk and export a CSV inspection report.
9. Use **Settings -> Reset Demo Data** at any time to restore the initial simulation baseline.

---

## 7. Machine Learning Workflow

- **Preprocessing:** Physical range validation, NaN/missing detection, and machine-baseline imputation.
- **Feature Engineering:** Temperature delta, vibration ratio, pressure delta, RPM ratio, current ratio, thermal-vibration interaction index, load ratio, and operating-age factor.
- **Unsupervised Anomaly Detection:** Isolation Forest trained on each machine's operating baseline paired with per-channel z-scores.
- **Risk Categories:**
  - `0–29`: Low Risk
  - `30–59`: Medium Risk
  - `60–79`: High Risk
  - `80–100`: Critical Risk
- **Gated Supervised Retraining:** Trains an L2-regularized Logistic Classifier on confirmed feedback labels, evaluates Accuracy/Precision/Recall/F1 on a stratified holdout split, and deploys the candidate model version only when validation criteria pass. If insufficient labels exist (`< 6` or imbalanced classes), retraining returns a clear insufficient-data notice and retains the active model.

---

## 8. Testing

### Integrated Server & ML Pipeline Tests
```bash
npx tsx --test server/ml.test.ts
```

### Python FastAPI Pytest Suite
```bash
cd backend
pytest -v
```

### Frontend TypeScript & Build Validation
```bash
npm run lint
npm run build
```

---

## 9. Deployment (Netlify + Render)

### Frontend on Netlify
1. Connect your repository to Netlify.
2. Netlify reads `netlify.toml` (`npm run build`, publish directory `dist`, SPA redirect `/* -> /index.html`).
3. Set environment variable `VITE_API_URL` to your deployed Render FastAPI URL (e.g., `https://predictiq-api.onrender.com`).

### Backend on Render
1. Deploy `backend/` as a Render Python Web Service using `backend/render.yaml` (or manually set build command `pip install -r requirements.txt` and start command `uvicorn app.main:app --host 0.0.0.0 --port $PORT`).
2. Configure `CORS_ORIGINS` with your Netlify site URL.
3. Attach a persistent Render Disk (or configure a PostgreSQL `DATABASE_URL`) so database records persist across redeploys.

---

## 10. Troubleshooting

- **CORS Errors when connecting Netlify to Render:** Ensure `CORS_ORIGINS` on Render includes the exact Netlify `https://...` origin with no trailing slash.
- **Retraining Blocked (`Insufficient labelled feedback`):** Confirm at least 6 feedback entries with at least 2 confirmed failures and 2 false alarms / non-failures.
- **Port 3000 Already in Use:** Stop conflicting local processes or set `PORT=3001` in `.env`.
