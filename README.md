# Fragments First

Fragments First helps patients preserve their original health narratives and prepare versioned summaries for professional review. It supports documentation and communication. It has no established clinical validation and provides no diagnosis or treatment recommendation.

## Local development

Use Python 3.13 and Node 24. Install from the repository root.

```powershell
npm ci
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade "pip>=26.2"
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt -c backend/requirements.lock
Copy-Item backend/.env.example backend/.env
```

Set a unique random `SECRET_KEY` in the ignored `backend/.env`. For live Gemini, configure `GEMINI_API_KEY` and leave `DEMO_MODE=false`. Enable voice transcription with `TRANSCRIPTION_PROVIDER=gemini`. In separate terminals run:

```powershell
.\.venv\Scripts\python.exe -m uvicorn main:app --app-dir backend --host 127.0.0.1 --port 8000
npm run dev -- --host 127.0.0.1
```

The Python lock records the verified Windows/Python 3.13 dependency versions. Audit the resolved environment separately when deploying on another platform.

The root Vite app serves [the frontend](http://127.0.0.1:5173/) and proxies `/api` to [FastAPI](http://127.0.0.1:8000/docs). The separate `frontend/` directory is a legacy frontend. Use the root lockfile and scripts for the medical edition.

## Architecture and access

- React renders the patient and professional portals. FastAPI validates bearer tokens, and SQLAlchemy stores narratives, structured intake snapshots, consent receipts, and audit events.
- Patient approval applies to one reconstruction version. Professional access also requires assignment and active, unexpired consent. Private drafts, supporting uploads and archived PDFs remain patient-only. Revocation blocks subsequent protected API requests.
- Logout clears browser session state. A previously copied bearer token remains valid until expiration unless the account is disabled or the signing key is rotated.
- Demo login and simulated AI are independent flags. Enable demo login only in a separate local workspace or database and storage roots with synthetic records. Production refuses both flags and blocks reserved demo identities.
- Live reconstruction quotes are matched to the original text. Exact quotes do not establish that the generated prose is medically accurate. Patients review and approve their own versions. Live failures are returned as errors. Voice transcription requires explicit consent and patient review.

## Release and operation

- Run `npm run lint` and `npm run build`. Run `python -m pytest /path/to/backend/tests` from a disposable working directory because the suite recreates a local test database and writes synthetic files.
- For production, configure HTTPS and explicit `FRONTEND_ORIGINS`, a unique high-entropy JWT secret, and both demo flags set to `false`. Serve the frontend with SPA fallback and route `/api` to FastAPI. Put request size and distributed abuse limits at the reverse proxy. Application throttles are per worker, and stored file limits do not replace a proxy body cap.
- Keep database, upload, and report directories private and outside any static web root. Back them up before startup migrations. Startup creates tables and applies additive compatibility migrations, including receipt restrictions on legacy sharing. Test upgrades against an isolated backup before production rollout.
- The synthetic provider smoke tests cover sample behavior. The planned live medical evaluation remains pending. See the in-app AI Transparency page for evaluation scope and limitations.

For Neon, Render, and Vercel, follow the [cloud deployment runbook](DEPLOYMENT.md).

See [backend setup and API routes](backend/README.md) for development details.
