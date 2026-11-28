# Cloud deployment

Start with an empty Neon database and a new private Render disk. Leave existing local SQLite data, patient records, and uploads on the local machine.

## 1. Neon

1. In the [Neon Console](https://console.neon.tech/), create a project in a region near Render and create an empty database named `fragments_first`.
2. Select **Connect** and choose the intended branch, database, and role. Copy the URL with **Connection pooling** on for `DATABASE_URL`. Turn pooling off and copy the direct URL for `DATABASE_MIGRATION_URL`. Both URLs must target the same branch and database. Keep the supplied TLS and channel-binding parameters. Standard `postgresql://` URLs select psycopg automatically. The Neon pooled runtime bypasses SQLAlchemy pooling. Direct runtime connections use a bounded pool. [Neon connection pooling](https://neon.com/docs/connect/connection-pooling)
3. Use a migration role with schema ownership. For a separate least-privilege runtime role, grant schema usage, application table read/write, sequence usage, and read-only access to `alembic_version` after migration. Grant access to new objects with future migrations. An isolated synthetic deployment can start with the owner role before separating roles.

From `backend/`, `alembic upgrade head` initializes or upgrades the schema and `alembic current` confirms the revision. Render runs the upgrade before startup. The baseline requires an empty database, refuses to adopt existing tables and cannot be downgraded. Back up and rehearse future upgrades on an isolated database first. PostgreSQL transactions use UTC. SQLite remains supported locally with its legacy startup compatibility path.

## 2. Render

After approval, select **New → Blueprint**, connect the repository, select `main`, and review [render.yaml](render.yaml). The equivalent manual settings are listed below. [Render web services](https://render.com/docs/web-services)

| Setting | Value |
| --- | --- |
| Service / runtime / root | Paid web service / Python 3.13 / `backend` |
| Branch / auto-deploy | `main` / off |
| Build | `pip install -r requirements.txt -c requirements.lock` |
| Pre-deploy | `alembic upgrade head` |
| Start | `uvicorn main:app --host 0.0.0.0 --port "$PORT" --workers 1` |
| Health check | `/ready` |
| Disk | `private-records` at `/var/data`, initially 1 GB |
| Instances | One |

| Environment variable | Value |
| --- | --- |
| `APP_ENV` | `production` |
| `DATABASE_URL` | Pooled Neon TLS URL |
| `DATABASE_MIGRATION_URL` | Direct Neon TLS URL |
| `SECRET_KEY` | Unique cryptographically random secret, at least 32 characters |
| `FRONTEND_ORIGINS` | Exact Vercel production HTTPS origin, no path |
| `GEMINI_API_KEY` | Backend-only Gemini key |
| `LLM_PROVIDER` | `gemini_direct` |
| `RECONSTRUCTION_MODEL` | `gemini-3.5-flash-lite` |
| `TRANSCRIPTION_PROVIDER` | `gemini` |
| `TRANSCRIPTION_MODEL` | `gemini-3.5-flash-lite` |
| `DEMO_MODE`, `LOCAL_DEMO_MODE`, `PUBLIC_DEMO_MODE` | `false` |
| `STORAGE_BACKEND` | `persistent_disk` |
| `STORAGE_ROOT` | `/var/data` |

Render provides `PORT`. `/health` is liveness and `/ready` checks database connectivity. Startup requires the current migration revision and a writable private disk mount. Uploads and PDFs stay under the disk in `uploads/` and `reports/`. Every download requires backend ownership authorization. Arrange database and disk backups independently. Render disks require a paid instance, support one instance, and interrupt service briefly during redeploys. Keep storage outside any static web root and apply an ingress body limit appropriate for upload sizes. [Render persistent disks](https://render.com/docs/disks) · [Render pre-deploy commands](https://render.com/docs/deploys)

## 3. Vercel

1. Import the repository as Vite. Set the production branch to `main`, use the repository root, select Node 24, install with `npm ci`, build with `npm run build`, and publish `dist`.
2. Use the expected Vercel HTTPS production origin in Render CORS. Once Render is ready, set the Vercel **Production** variable `VITE_API_URL` to the Render HTTPS origin plus `/api`. This is the only frontend deployment variable. Redeploy whenever it changes. Set no backend secrets in Vercel.
3. Confirm the actual frontend origin matches CORS. Refresh `/patient/login` directly and verify synthetic authentication, uploads and downloads, consent and revocation. Provision professional accounts through a trusted administrator using the backend bcrypt helper. Public signup creates patients only. [Vercel SPA rewrites](https://vercel.com/kb/guide/why-is-my-deployed-project-giving-404)

Neon, Render, Vercel, and Gemini accounts are required. Render compute and disk are paid. Check the other service quotas and billing before provisioning.

## Optional public hackathon demo

Apply Alembic with the direct database URL before enabling `PUBLIC_DEMO_MODE=true`. Leave `LOCAL_DEMO_MODE=false` and `DEMO_MODE=false`. Use an event database without real patient data when possible. Both login pages get demo availability from the backend. Each new session provisions a separate fictional patient, professional and history. Use the portal banner to switch roles within the same session. Normal credentials still use normal authentication and normal AI settings.

The public demo expires after 45 minutes. Signing out closes the pair, and new session creation deactivates expired pairs. Records are retained. A database can retain up to 1,000 sessions, with at most 80 active at a time. Plan a dedicated event database if sustained demo access is needed. No shared password is issued. Limits are four starts per IP per minute, 120 authenticated requests per session per minute, 80 writes and eight simulated reconstructions or corrections per session. Record writes are capped at 16 KiB each. Binary uploads, voice transcription, PDF generation and other provider-backed tools are disabled for public visitors. Public demo reconstruction is labeled simulated and never calls Gemini.

Turn the flag off and restart to disable entry and existing public demo tokens. Keep both local/shared demo flags off in production. Put request-size and abuse limits at ingress before public release.

## Optional local synthetic demo

Use a fresh local SQLite file and separate file directories. Set `APP_ENV=development`, `LOCAL_DEMO_MODE=true`, and unique demo account passwords. Set `DEMO_MODE=true` to avoid provider calls. From `backend/` run `python -m app.database.demo_seed --confirm-isolated`. Both demo flags are prohibited in production and on PostgreSQL.
