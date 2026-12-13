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

Alembic reads `DATABASE_URL` from `backend/.env`. From `backend/`, inspect the current revision state with:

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

CORS origins are configured with `ALLOWED_CORS_ORIGINS` as a JSON array. Development defaults allow the Vite origins `http://localhost:5173` and `http://127.0.0.1:5173`.
