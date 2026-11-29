# Cloud deployment

For a first deployment, use an empty Neon database and Render Free with database-backed file storage. Leave existing local SQLite data, patient records, and uploads on the local machine.

## 1. Neon

1. In the [Neon Console](https://console.neon.tech/), create a project in a region near Render and create an empty database named `fragments_first`.
2. Select **Connect** and choose the intended branch, database, and role. Copy the URL with **Connection pooling** on for `DATABASE_URL`. Turn pooling off and copy the direct URL for `DATABASE_MIGRATION_URL` in your local migration environment. Only the pooled URL is needed at Render runtime. Both URLs must target the same branch and database. Keep the supplied TLS and channel-binding parameters. Standard `postgresql://` URLs select psycopg automatically. The Neon pooled runtime bypasses SQLAlchemy pooling. Direct runtime connections use a bounded pool. [Neon connection pooling](https://neon.com/docs/connect/connection-pooling)
3. Use a migration role with schema ownership. For a separate least-privilege runtime role, grant schema usage, application table read/write, sequence usage, and read-only access to `alembic_version` after migration. Grant access to new objects with future migrations. An isolated synthetic deployment can start with the owner role before separating roles.

From `backend/`, load both Neon URLs through your local environment or ignored `.env`. Set `LOCAL_DEMO_MODE=false` and `DEMO_MODE=false` before connecting to PostgreSQL. Run `alembic upgrade head` before every deploy that changes the schema. Confirm revision `0003` with `alembic current`. Render Free has no pre-deploy hook and startup refuses an outdated schema. The baseline requires an empty database, refuses to adopt existing tables and cannot be downgraded. Back up and rehearse future upgrades on an isolated database first. PostgreSQL transactions use UTC. SQLite remains supported locally with its legacy startup compatibility path.

## 2. Render

After approval, select **New → Blueprint**, connect the repository, select `main`, and review [render.yaml](render.yaml). The equivalent manual settings are listed below. [Render web services](https://render.com/docs/web-services)

| Setting | Value |
| --- | --- |
| Service / runtime / root | Free web service / Python 3.13 / `backend` |
| Branch / auto-deploy | `main` / off |
| Build | `pip install -r requirements.txt -c requirements.lock` |
| Start | `uvicorn main:app --host 0.0.0.0 --port "$PORT" --workers 1` |
| Health check | `/ready` |
| Instances | One |

| Environment variable | Value |
| --- | --- |
| `PYTHON_VERSION` | `3.13.11` |
| `APP_ENV` | `production` |
| `DATABASE_URL` | Pooled Neon TLS URL |
| `SECRET_KEY` | Unique cryptographically random secret, at least 32 characters |
| `FRONTEND_ORIGINS` | Exact Vercel production HTTPS origin, no path |
| `GEMINI_API_KEY` | Backend-only Gemini key |
| `LLM_PROVIDER` | `gemini_direct` |
| `RECONSTRUCTION_MODEL` | `gemini-3.5-flash-lite` |
| `TRANSCRIPTION_PROVIDER` | `gemini` |
| `TRANSCRIPTION_MODEL` | `gemini-3.5-flash-lite` |
| `DEMO_MODE`, `LOCAL_DEMO_MODE` | `false` |
| `PUBLIC_DEMO_MODE` | `true` for the event once the demo database is ready. Defaults to `false`. |
| `PUBLIC_DEMO_DATABASE_URL` | Pooled TLS URL for the separate demo database, using the SQL-created `fragments_demo_app` runtime role. Required when public demo is enabled. |
| `STORAGE_BACKEND` | `database` |

Render provides `PORT`. `/health` is liveness and `/ready` checks database connectivity. Startup requires the current Alembic revision. Supporting documents and saved PDFs are stored in private PostgreSQL BYTEA rows. Every download checks ownership. Temporary local files used for parsing or PDF rendering are discarded. Existing filesystem records are never imported automatically.

Database storage allows **2 MiB per file**, **8 MiB and 32 files per account**, and **64 MiB and 512 files across the database**, shared by uploads and PDFs. Quota failures leave no metadata or binary row. These are application caps on file payloads. Monitor total Neon storage, including indexes, extracted text, database overhead and history. Public demos still disable uploads and PDF generation. Local development can keep `STORAGE_BACKEND=filesystem` and existing `UPLOAD_DIR` and `REPORTS_DIR`.

Render Free is intended for synthetic demonstrations. It can sleep when idle and has an ephemeral filesystem. Back up the database and apply an ingress request-size limit. [Render Free limitations](https://render.com/docs/free) · [Render deploy commands](https://render.com/docs/deploys)

## 3. Vercel

1. Import the repository as Vite. Set the production branch to `main`, use the repository root, select Node 24, install with `npm ci`, build with `npm run build`, and publish `dist`.
2. Use the expected Vercel HTTPS production origin in Render CORS. Once Render is ready, set the Vercel **Production** variable `VITE_API_URL` to the Render HTTPS origin plus `/api`. This is the only frontend deployment variable. Redeploy whenever it changes. Set no backend secrets in Vercel.
3. Confirm the actual frontend origin matches CORS. Refresh `/patient/login` directly and verify synthetic authentication, uploads and downloads, consent and revocation. Provision professional accounts through a trusted administrator using the backend bcrypt helper. Public signup creates patients only. [Vercel SPA rewrites](https://vercel.com/kb/guide/why-is-my-deployed-project-giving-404)

Neon, Render, Vercel, and Gemini accounts are required. This setup uses Render Free without a disk. Check Neon, Vercel, and Gemini quotas and billing before provisioning.

## Optional public hackathon demo

1. Create an empty PostgreSQL database named `fragments_first_demo`. Use a dedicated runtime role with access only to the demo database. Keep the existing primary runtime URL and role. Use a different database name from the primary. Create the demo database empty, with no patient data or copied production snapshots.
2. Run `alembic upgrade head` and `alembic current` from `backend/` using a local migration environment with the **demo** pooled URL as `DATABASE_URL` and the **demo** direct URL as `DATABASE_MIGRATION_URL`. Set all three demo flags to `false` for the migration. Confirm revision `0003` on both databases before deploying. Repeat this process for each database on future schema releases.
3. After the code is approved and pushed, set `PUBLIC_DEMO_DATABASE_URL` to the demo runtime URL in Render. Set `PUBLIC_DEMO_MODE=true`, keep `LOCAL_DEMO_MODE=false` and `DEMO_MODE=false`, and deploy the approved commit. Use `FRONTEND_ORIGINS=https://fragments-first.vercel.app` for the current deployment.
4. Deploy the same commit to Vercel with the Production variable `VITE_API_URL=https://fragments-first.onrender.com/api`. Check Render `/ready` and `/api/auth/demo-status` for readiness and both advertised roles. Check both demo links on the landing page and the corresponding login buttons. Start a Patient Demo, change consent and approve a reconstruction, then switch roles from the portal banner to check professional visibility and access logs. Verify normal sign-in separately.

Each new session provisions a fictional patient, professional, and history in one transaction. Retrying the same start for the same role with the same random UUIDv4 `Idempotency-Key` returns the existing active session. Use a fresh key to start a new session. Public demo records and their audit logs reside in the demo database. Normal sign-in uses the primary database.

The public demo expires after 45 minutes. Signing out closes the pair, and new session creation deactivates expired pairs. Records are retained. A database can retain up to 1,000 sessions, with at most 80 active at a time. Plan a dedicated event database if sustained demo access is needed. No shared password is issued. Limits are four starts per IP per minute, 120 authenticated requests per session per minute, 80 writes and eight simulated reconstructions or corrections per session. Record writes are capped at 16 KiB each. Binary uploads, voice transcription, PDF generation and other provider-backed tools are disabled for public visitors. Public demo reconstruction is labeled simulated and never calls Gemini.

Turn the flag off and restart to disable entry and existing public demo tokens. Keep both local/shared demo flags off in production. Put request-size and abuse limits at ingress before public release.

## Optional local synthetic demo

Use a fresh local SQLite file and separate file directories. Set `APP_ENV=development`, `LOCAL_DEMO_MODE=true`, and unique demo account passwords. Set `DEMO_MODE=true` to avoid provider calls. From `backend/` run `python -m app.database.demo_seed --confirm-isolated`. Both demo flags are prohibited in production and on PostgreSQL.
