from fastapi.testclient import TestClient
from app.main import app


def test_health_endpoint():
    with TestClient(app) as client:
        resp = client.get("/api/health")
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "ok"
        assert data["machines_registered"] >= 5


def test_demo_session_and_full_ml_workflow():
    with TestClient(app) as client:
        # 1. Start demo evaluator session
        auth_resp = client.post("/api/auth/demo-session")
        assert auth_resp.status_code == 200
        token = auth_resp.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        # 2. List machines
        machines_resp = client.get("/api/machines", headers=headers)
        assert machines_resp.status_code == 200
        machines = machines_resp.json()["machines"]
        assert len(machines) >= 5
        target_id = machines[0]["id"]

        # 3. Upload CSV with missing value imputation check
        csv_payload = (
            "temperature,vibration,pressure,rpm,current,operating_hours\n"
            "63.0,2.1,6.2,1810,20.0,1500\n"
            ",4.4,5.3,1950,28.5,1502\n"
        )
        csv_resp = client.post(
            "/api/readings/upload-csv",
            json={"machine_id": target_id, "csv_content": csv_payload},
            headers=headers,
        )
        assert csv_resp.status_code == 201
        assert csv_resp.json()["imported_rows"] == 2
        assert csv_resp.json()["imputed_rows"] == 1

        # 4. Run prediction and confirm insufficient data guard before 6 labels
        pred_resp = client.post("/api/predictions/run", json={"machine_id": target_id}, headers=headers)
        assert pred_resp.status_code == 201
        assert 0 <= pred_resp.json()["prediction"]["risk_score"] <= 100

        retrain_early = client.post("/api/feedback/retrain", headers=headers)
        assert retrain_early.status_code == 400

        # 5. Submit 6 balanced feedback outcomes and verify retraining succeeds
        for i in range(3):
            client.post(
                "/api/feedback",
                json={"machine_id": target_id, "outcome": "actual_failure", "notes": f"Confirmed bearing wear #{i}"},
                headers=headers,
            )
            client.post(
                "/api/feedback",
                json={"machine_id": target_id, "outcome": "false_alarm", "notes": f"Transient spike #{i}"},
                headers=headers,
            )

        retrain_ok = client.post("/api/feedback/retrain", headers=headers)
        assert retrain_ok.status_code == 200
        assert retrain_ok.json()["success"] is True
        assert "training_record" in retrain_ok.json()
