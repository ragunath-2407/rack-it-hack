# PredictIQ FastAPI + scikit-learn Backend

## Local Setup

```bash
cd backend
python -m venv .venv
source .venv/bin/activate  # On Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload --port 8000
```

Interactive Swagger API documentation is available at `http://localhost:8000/docs`.

## Running Tests

```bash
cd backend
pytest -v
```

## Render Deployment

1. Create a new **Web Service** on Render pointing to the `backend/` root directory.
2. Build Command: `pip install -r requirements.txt`
3. Start Command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
4. Set `CORS_ORIGINS` to your Netlify frontend URL (e.g., `https://predictiq-app.netlify.app`).
5. For persistent SQLite storage across restarts on Render, attach a Render Disk mounted at `/opt/render/project/src/data` and set `DATABASE_URL=sqlite:////opt/render/project/src/data/predictiq.db` (or set `DATABASE_URL` to a PostgreSQL connection string).
