# INTRASENSE Backend

Minimal FastAPI foundation for the INTRASENSE urban mobility intelligence platform. The health endpoint reports only that the API process responds; it does not check external services.

## Requirements

Python 3.12 or newer.

## Set up a virtual environment

From the repository root:

```powershell
cd backend
py -3.12 -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
Copy-Item .env.example .env
```

On macOS or Linux, create/activate the environment with `python3.12 -m venv .venv` and `source .venv/bin/activate`; copy `.env.example` to `.env` with `cp .env.example .env`.

## Run the development server

```bash
uvicorn app.main:app --reload
```

The API is available at `http://127.0.0.1:8000`. Interactive Swagger UI is at `http://127.0.0.1:8000/docs`; the OpenAPI document is at `/openapi.json`.

## Run tests

```bash
python -m pytest
```

## Endpoint

| Method | Path | Response |
| --- | --- | --- |
| `GET` | `/api/v1/health` | `{"status":"ok"}` |

CORS origins are configured with `ALLOWED_CORS_ORIGINS` as a JSON array. Development defaults allow the Vite origins `http://localhost:5173` and `http://127.0.0.1:5173`.
