# Railway deployment

## Service architecture

Use the same backend Docker image for two Railway services:

- **API service:** runs FastAPI.
- **Worker service:** runs the Celery worker.
- **Redis service:** provides the shared Celery broker and result backend.
- **Neon PostgreSQL:** provides the external database.

The API and worker services should use `backend/` as their Railway root directory and
`/Dockerfile` as their Dockerfile path.

## Start commands

API service:

```text
uvicorn app.main:app --host 0.0.0.0 --port $PORT
```

The Dockerfile uses this command by default and falls back to port `8000` when
`PORT` is absent.

Worker service override:

```text
celery -A app.core.tasks:celery_app worker --loglevel=info --concurrency=1
```

The worker command must be configured as the worker service's Railway start-command
override. It uses the same image and application package.

## Environment variables

Use the existing settings names:

| Variable | Purpose |
| --- | --- |
| `NEON_POOLED_DATABASE_URL` | FastAPI application database connection. Use the Neon pooled URL. |
| `NEON_DIRECT_DATABASE_URL` | Alembic migration connection. Use the Neon direct URL. |
| `DATABASE_URL` | Local fallback used when the corresponding Neon URL is absent. |
| `CELERY_BROKER_URL` | Shared Celery broker. Set to the Railway Redis private URL. |
| `CELERY_RESULT_BACKEND` | Celery result backend. Set to the Railway Redis private URL. |
| `PORT` | Injected by Railway for the API service. |

Optional application settings have existing defaults:

- `APP_NAME`
- `ENVIRONMENT`
- `API_PREFIX`
- `ALLOWED_CORS_ORIGINS`
- `INGESTION_RATE_LIMIT_PER_MINUTE`
- `LIFECYCLE_RATE_LIMIT_PER_MINUTE`
- `INGESTION_MAX_BATCH_SIZE`
- `TRIP_TRIM_DISTANCE_M`
- `CONSENT_VERSION`

Do not add credentials or private connection strings to source files or Docker
images. Configure them in Railway's service variables.

## Database and migrations

FastAPI prefers `NEON_POOLED_DATABASE_URL` and falls back to `DATABASE_URL`.
Alembic prefers `NEON_DIRECT_DATABASE_URL` and falls back to `DATABASE_URL`.

The API and worker containers do not run migrations automatically. Apply the
existing migration chain once, before starting hosted services:

```text
alembic upgrade head
```

Run this as a one-time Railway job or shell command using the same backend image,
with `NEON_DIRECT_DATABASE_URL` configured. Do not run it as the API or worker
default start command.

The migration command must remain unchanged; do not edit migration files or
migration history.

## Redis

Set both `CELERY_BROKER_URL` and `CELERY_RESULT_BACKEND` to the Railway Redis
private URL. The local defaults remain:

- `CELERY_BROKER_URL=memory://`
- `CELERY_RESULT_BACKEND=cache+memory://`

The Celery application keeps eager execution disabled.

## Health check

Use the API health path:

```text
/api/v1/health
```

The database-specific health path is:

```text
/api/v1/health/database
```

## Worker verification

After the worker service starts:

1. Check the Railway logs for the Celery worker banner and the registered task
   `intrasense.process_completed_trip`.
2. Submit a completed-trip task through the existing API flow.
3. Confirm the worker logs show the task being received and processed.
4. Confirm the task result is available through the configured Redis result backend.

Do not use a paid service or change the existing Celery task implementation.
