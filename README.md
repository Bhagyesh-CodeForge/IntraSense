# INTRASENSE

## Local database

The local database runs PostgreSQL 17 with TimescaleDB and PostGIS. The Compose service publishes PostgreSQL only on `127.0.0.1:5432`; application containers are not defined here.

### Configure

Copy `.env.example` to `.env` and set a local database password:

```powershell
Copy-Item .env.example .env
```

Compose reads `POSTGRES_DB`, `POSTGRES_USER`, and `POSTGRES_PASSWORD` from `.env`. Keep `.env` local; Git ignores it.

### Start and check health

```powershell
docker compose -p intrasense-db up -d db
docker compose -p intrasense-db ps
```

Wait for the `db` service health status to show `healthy` before connecting.

### Connect from the host

Use `localhost` (or `127.0.0.1`), port `5432`, and the database name, username, and password from `.env`. For example, with `psql` installed:

```powershell
psql "host=127.0.0.1 port=5432 dbname=intrasense user=intrasense"
```

The example connection values assume the defaults in `.env.example`; change them if you edited `.env`. At the `psql` prompt, enter the configured password. To make the bundled extensions available in the database, a PostgreSQL superuser can run:

```sql
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS timescaledb;
```

### Logs and shutdown

Follow database logs with:

```powershell
docker compose -p intrasense-db logs -f db
```

Stop the service while keeping its data with:

```powershell
docker compose -p intrasense-db down
```

The named `postgres_data` volume persists the database across container restarts and `docker compose down`. Do not remove the volume when stopping the service.

Open a PostgreSQL shell with:

```powershell
docker compose -p intrasense-db exec db psql -U intrasense -d intrasense
```

`docker compose -p intrasense-db down -v` removes the named volume and permanently deletes its database data.
