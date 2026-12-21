# INTRASENSE Backend

Minimal FastAPI foundation for the INTRASENSE urban mobility intelligence platform. The health endpoint reports only that the API process responds; it does not check external services.

The backend uses SQLAlchemy's async engine/session layer and Alembic. Application models cover anonymous devices, trips, GPS pings, and location-based commuter reports.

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

`backend/.env` configures the locally running FastAPI process, including `DATABASE_URL`. The repository root `.env` is separate and is consumed by Docker Compose to configure PostgreSQL. Set the same local database password in the async URL (`postgresql+asyncpg://...`) that you configured in the root `.env`. Do not commit either `.env` file.

For hosted Neon environments, set `NEON_POOLED_DATABASE_URL` for FastAPI and `NEON_DIRECT_DATABASE_URL` for Alembic. FastAPI prefers the pooled Neon URL and falls back to `DATABASE_URL`; Alembic prefers the direct Neon URL and falls back to `DATABASE_URL`. Neon URLs use certificate-verified TLS with hostname checking. Local Docker URLs do not require Neon-specific SSL configuration.

Start PostgreSQL from the repository root with `docker compose -p intrasense-db up -d db` before checking the database endpoint.

## Run the development server

```bash
uvicorn app.main:app --reload
```

The API is available at `http://127.0.0.1:8000`. Interactive Swagger UI is at `http://127.0.0.1:8000/docs`; the OpenAPI document is at `/openapi.json`.

## Health checks

`GET /api/v1/health` checks only the API process. `GET /api/v1/health/database` executes `SELECT 1` and returns 503 if PostgreSQL cannot be reached.

## Run tests

```bash
python -m pytest
```

Run Docker-backed integration tests separately after starting PostgreSQL:

```bash
python -m pytest -m integration
```

Ordinary tests exclude the integration marker and do not require PostgreSQL:

```bash
python -m pytest -m "not integration"
```

## Alembic migrations

Alembic reads `NEON_DIRECT_DATABASE_URL` when present, otherwise `DATABASE_URL`, from `backend/.env`. From `backend/`, inspect the current revision state with:

```bash
alembic current
```

Inspect migration history and discover the initial revision with:

```bash
alembic heads
alembic history
alembic revision --autogenerate -m "describe the next change"
```

Apply the initial schema from `backend/`:

```bash
alembic upgrade head
```

The initial revision is `1fc6a2d7b8e4`. It creates the `devices`, `trips`, `pings`, and `reports` tables, checks for and enables PostGIS and TimescaleDB, and converts `pings` into a hypertable partitioned by `timestamp`.
The follow-up revision is `7e2b4c1a9d5f`. It adds bearer-token hashes and revocation state to devices and creates consent records.

Verify the extensions and spatial columns:

```bash
docker exec intrasense-db-db-1 psql -U intrasense -d intrasense -c "SELECT extname FROM pg_extension WHERE extname IN ('postgis','timescaledb') ORDER BY extname;"
docker exec intrasense-db-db-1 psql -U intrasense -d intrasense -c "SELECT f_table_name, f_geometry_column, type, srid FROM geometry_columns WHERE f_table_schema = 'public' AND f_table_name IN ('pings','reports') ORDER BY f_table_name;"
docker exec intrasense-db-db-1 psql -U intrasense -d intrasense -c "SELECT hypertable_schema, hypertable_name, num_dimensions FROM timescaledb_information.hypertables WHERE hypertable_name = 'pings';"
docker exec intrasense-db-db-1 psql -U intrasense -d intrasense -c "SELECT dimension_number, column_name FROM timescaledb_information.dimensions WHERE hypertable_name = 'pings';"
```

## Endpoint

| Method | Path | Response |
| --- | --- | --- |
| `GET` | `/api/v1/health` | `{"status":"ok"}` |
| `GET` | `/api/v1/health/database` | `{"status":"ok"}` or HTTP 503 |
| `POST` | `/api/v1/trips/start` | Create an anonymous identity and active trip |
| `POST` | `/api/v1/ingest/pings` | Insert an authenticated batch of GPS pings |
| `POST` | `/api/v1/trips/end` | Complete a trip and queue ML processing |

### Anonymous trip flow

1. Send explicit consent and a supported vehicle type to start a trip:

```json
{"vehicle_type":"shared_auto","consent":true}
```

The response contains an `anon_id`, `trip_id`, and `access_token`. Store the token only in the contributor client.

2. Send subsequent requests with `Authorization: Bearer <access_token>`.

Ping example:

```json
{
  "trip_id": "00000000-0000-0000-0000-000000000000",
  "pings": [{
    "ping_id": "11111111-1111-1111-1111-111111111111",
    "timestamp": "2026-12-14T10:00:05Z",
    "lat": 18.5204,
    "lon": 73.8567,
    "speed_kmh": 24.5,
    "heading": 180,
    "accuracy_m": 8,
    "passenger_load": "half",
    "event_type": null
  }]
}
```

End-trip example:

```json
{
  "trip_id": "00000000-0000-0000-0000-000000000000",
  "ended_at": "2026-12-14T10:45:00Z"
}
```

Anonymous identities rotate after 24 hours. Only a SHA-256 hash of the bearer token is stored. Consent is recorded in `consent_records`.

### Privacy and ML boundary

Raw pings remain in PostGIS storage. Before ML processing, the completed-trip Celery task sorts pings by timestamp and removes the first and last 200 metres, then maps fields to the agreed ML DataFrame contract. The default Celery broker/result backend is process-local memory; no Redis dependency is introduced. No ML package or ML output model is invented in this milestone.

The project resources do not specify a retention duration, so automated data retention is not introduced.

CORS origins are configured with `ALLOWED_CORS_ORIGINS` as a JSON array. Development defaults allow the Vite origins `http://localhost:5173` and `http://127.0.0.1:5173`.
