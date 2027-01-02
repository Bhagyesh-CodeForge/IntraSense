# IntraSense Hosted Demo Deployment

This guide prepares the hosted demo using:

- Render free Web Service: FastAPI API
- Render Static Site: frontend
- Railway Redis: public Redis URL
- Railway worker: Celery worker
- Neon: PostgreSQL database

Do not run `docker compose down`. The local Docker database and Redis volumes are not part of hosted deployment.

## 1. Create Neon database URLs

In Neon:

1. Open the IntraSense project.
2. Copy the pooled connection string.
3. Copy the direct connection string.
4. Keep the direct string for migrations.
5. Keep the pooled string for API and worker runtime.

The direct URL must be used by `alembic upgrade head`. The pooled URL is used by the API and worker.

## 2. Create Railway Redis

1. Open Railway.
2. Create a new project.
3. Add a Redis service.
4. Open the Redis service.
5. Enable Public Networking.
6. Copy the public Redis URL.

The public URL usually looks like:

```text
redis://default:PASSWORD@HOST:PORT
```

Use:

```text
CELERY_BROKER_URL=redis://default:PASSWORD@HOST:PORT/0
CELERY_RESULT_BACKEND=redis://default:PASSWORD@HOST:PORT/1
```

The API must use the Railway public Redis URL, not `127.0.0.1`.

## 3. Create Railway Celery worker

1. In Railway, add a new service from the GitHub repository.
2. Select branch `main`.
3. Set Root Directory to `backend`.
4. Use the existing `backend/Dockerfile`.
5. Set the Start Command to:

```text
celery -A app.core.tasks.celery_app worker --loglevel=info --concurrency=1
```

6. Add the worker environment variables below.
7. Deploy.
8. Confirm the worker log shows `celery@... ready`.

Worker variables:

```text
ENVIRONMENT=production
NEON_POOLED_DATABASE_URL=<Neon pooled URL>
NEON_DIRECT_DATABASE_URL=<Neon direct URL>
DEMO_API_KEY=<same demo key used by API and frontend>
CELERY_BROKER_URL=<Railway public Redis URL>/0
CELERY_RESULT_BACKEND=<Railway public Redis URL>/1
```

Optional worker settings with defaults:

```text
API_PREFIX=/api/v1
INGESTION_RATE_LIMIT_PER_MINUTE=120
LIFECYCLE_RATE_LIMIT_PER_MINUTE=30
INGESTION_MAX_BATCH_SIZE=500
TRIP_TRIM_DISTANCE_M=200
CONSENT_VERSION=1
```

Do not set `DATABASE_URL` on the worker if `NEON_POOLED_DATABASE_URL` is set.

## 4. Create Render API web service

1. Open Render.
2. New > Web Service.
3. Connect the GitHub repository.
4. Select branch `main`.
5. Set Root Directory to `backend`.
6. Runtime: Docker.
7. Dockerfile Path: `Dockerfile`.
8. Docker Build Context: `.`
9. Instance: Free.
10. Set Health Check Path to `/api/v1/health`.
11. Add the API environment variables below.
12. Deploy.
13. Copy the service URL, for example `https://intrasense-api.onrender.com`.

API variables:

```text
ENVIRONMENT=production
NEON_POOLED_DATABASE_URL=<Neon pooled URL>
NEON_DIRECT_DATABASE_URL=<Neon direct URL>
DEMO_API_KEY=<same demo key used by worker and frontend>
ALLOWED_CORS_ORIGINS=["https://YOUR-STATIC-SITE.onrender.com"]
CELERY_BROKER_URL=<Railway public Redis URL>/0
CELERY_RESULT_BACKEND=<Railway public Redis URL>/1
API_PREFIX=/api/v1
INGESTION_RATE_LIMIT_PER_MINUTE=120
LIFECYCLE_RATE_LIMIT_PER_MINUTE=30
INGESTION_MAX_BATCH_SIZE=500
TRIP_TRIM_DISTANCE_M=200
CONSENT_VERSION=1
```

`ALLOWED_CORS_ORIGINS` is JSON. The value must include the exact frontend origin, including `https://`, with no trailing slash.

If the frontend has a custom domain, include it too:

```text
ALLOWED_CORS_ORIGINS=["https://YOUR-STATIC-SITE.onrender.com","https://demo.example.com"]
```

Do not set `DATABASE_URL` on the API if `NEON_POOLED_DATABASE_URL` is set.

The API Dockerfile already starts:

```text
uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}
```

## 5. Create Render frontend static site

1. Open Render.
2. New > Static Site.
3. Connect the GitHub repository.
4. Select branch `main`.
5. Set Root Directory to `frontend`.
6. Build Command:

```text
npm ci && npm run build
```

7. Publish Directory:

```text
dist
```

8. Add Rewrite:

```text
Source: /*
Destination: /index.html
Action: Rewrite
```

9. Add frontend environment variables:

```text
VITE_API_BASE_URL=https://YOUR-API.onrender.com
VITE_DEMO_API_KEY=<same demo key used by API and worker>
```

10. Deploy.
11. Copy the static site URL.
12. Return to the Render API service and update `ALLOWED_CORS_ORIGINS` to the exact static site URL.
13. Redeploy the API after changing CORS.

The frontend static site must use HTTPS. The phone `/driver` page requires HTTPS or localhost for browser geolocation.

## 6. Verify hosted services

After all services deploy:

1. Open `https://YOUR-API.onrender.com/api/v1/health`.
2. Confirm the API health response is 200.
3. Open `https://YOUR-STATIC-SITE.onrender.com/planner`.
4. Confirm Overview loads.
5. Open Route Explorer.
6. Open Demand Analytics.
7. Open Stop Explorer.
8. Open Congestion Analysis.
9. Open Transit Gap Analysis.
10. Confirm API error text appears if any API request fails.
11. Open `/driver` on HTTPS.
12. Confirm Start Trip is available.
13. Confirm the active-trip status shows `Screen awake` when Wake Lock works.

## 7. Neon migration gate

Do not run the Neon migration until explicit approval is given.

When approval is given, run from `backend`:

```powershell
$env:NEON_DIRECT_DATABASE_URL="<Neon direct URL>"
alembic upgrade head
```

Confirm the migration chain includes:

```text
e2f4a8c1b9d7
```

Confirm `network_aggregates` has:

```text
stops
gap_analysis
```

## 8. Hosted replay gate

Run the replay only after:

1. Neon migration approval was given.
2. `alembic upgrade head` completed.
3. `e2f4a8c1b9d7` was confirmed.
4. Hosted API is live.
5. Hosted Celery worker is ready.
6. Hosted Redis public URL is used by API and worker.

Run from `backend`:

```powershell
python scripts/replay_trip.py `
  --api-base https://YOUR-API.onrender.com `
  --demo-key <same demo key> `
  --corridors-file scripts/replay_corridors.json `
  --trips 100 `
  --duration-minutes 15 `
  --interval-seconds 5 `
  --seed 20261230
```

The replay uses normal start, ping and end endpoints. It does not insert directly into the database.

## 9. Environment variable summary

### Render API

Required:

```text
NEON_POOLED_DATABASE_URL
NEON_DIRECT_DATABASE_URL
DEMO_API_KEY
ALLOWED_CORS_ORIGINS
CELERY_BROKER_URL
CELERY_RESULT_BACKEND
```

Recommended:

```text
ENVIRONMENT=production
API_PREFIX=/api/v1
INGESTION_RATE_LIMIT_PER_MINUTE=120
LIFECYCLE_RATE_LIMIT_PER_MINUTE=30
INGESTION_MAX_BATCH_SIZE=500
TRIP_TRIM_DISTANCE_M=200
CONSENT_VERSION=1
```

### Railway worker

Required:

```text
NEON_POOLED_DATABASE_URL
NEON_DIRECT_DATABASE_URL
DEMO_API_KEY
CELERY_BROKER_URL
CELERY_RESULT_BACKEND
```

Recommended:

```text
ENVIRONMENT=production
API_PREFIX=/api/v1
INGESTION_RATE_LIMIT_PER_MINUTE=120
LIFECYCLE_RATE_LIMIT_PER_MINUTE=30
INGESTION_MAX_BATCH_SIZE=500
TRIP_TRIM_DISTANCE_M=200
CONSENT_VERSION=1
```

### Render frontend

Required:

```text
VITE_API_BASE_URL
VITE_DEMO_API_KEY
```

### Railway Redis

No application environment variables are required. Enable Public Networking and copy the public URL.
