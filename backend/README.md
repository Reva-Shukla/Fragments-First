# Fragments First backend

The FastAPI backend supports patient-history documentation and communication. It
does not provide diagnosis or treatment decisions. Demo histories are synthetic
and are not clinical records.

## Local setup

Use Python 3.9 or later. From the repository root in PowerShell:

```powershell
python -m venv backend\.venv
backend\.venv\Scripts\Activate.ps1
python -m pip install -r backend\requirements.txt -c backend\requirements.lock
if (-not (Test-Path -LiteralPath 'backend\.env')) {
    Copy-Item backend\.env.example backend\.env
}
```

`backend\.env` is ignored by Git. Set a unique `SECRET_KEY` of at least 32
characters for every environment, and keep provider keys and secrets there,
never in source files or logs. Defaults keep local demo login, AI demo
responses, and transcription disabled. Production rejects missing or known
fallback JWT secrets, demo authentication/AI mode, wildcard CORS, and
non-HTTPS origins. Do not configure production or shared environments for the
local demo.

## Isolated synthetic demo

Run the demo from a dedicated working directory so the SQLite database, uploads,
and reports are kept outside the repository. This example uses a directory under
the current user's local application data:

```powershell
$demoRoot = Join-Path $env:LOCALAPPDATA ('FragmentsFirst\medical-demo-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $demoRoot | Out-Null
Set-Location $demoRoot

$env:DATABASE_URL = 'sqlite:///./fragments_first_medical_demo.db'
$env:UPLOAD_DIR = Join-Path $demoRoot 'uploads'
$env:REPORTS_DIR = Join-Path $demoRoot 'reports'
$env:LOCAL_DEMO_MODE = 'true'
$env:DEMO_MODE = 'true'
$env:TRANSCRIPTION_PROVIDER = 'none'
$env:GEMINI_API_KEY = ''
$env:PRUNE_API_KEY = ''
$env:SECRET_KEY = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
$env:PYTHONPATH = 'E:\fragments_first\backend'
```

Before sharing the demo, set unique local-only values for
`DEMO_VICTIM_PASSWORD` and `DEMO_INVESTIGATOR_PASSWORD` in the current process
environment or uncommitted `backend\.env`. Never reuse demo passwords outside
the isolated local database; the seeder refuses to run while either password
is unset. The corresponding synthetic accounts are
`patient.demo@example.com` and `professional.demo@example.com`; these reserved
example addresses are not real accounts.
Older databases may still contain legacy demo records. The seeder does not
delete or rewrite existing rows; use the fresh isolated database above rather
than pointing this demo at an existing database.

Create the schema and seed the three fictional histories:

```powershell
python -m app.database.demo_seed --confirm-isolated
```

Start the server on loopback only:

```powershell
python -m uvicorn main:app --app-dir 'E:\fragments_first\backend' --host 127.0.0.1 --port 8000
```

Use the Patient Portal or Professional Portal demo-session flow while
`LOCAL_DEMO_MODE=true`. The JSON login endpoint also accepts the locally
configured synthetic-account credentials. Do not expose this service to a
network: local demo mode creates accounts and enables demo responses, not a
production authentication boundary.

To reset the demo, stop the server, confirm `$demoRoot` is the dedicated demo
directory, then delete only
`$demoRoot\fragments_first_medical_demo.db` (and, if needed, its SQLite
`-wal`/`-shm` files). Do not remove or overwrite `backend\fragment_first.db`,
`backend\test_fragment_first.db`, or any other database.

## Tests

`tests\conftest.py` removes a relative `test_fragment_first.db` before and after
the suite. Run tests from a fresh directory outside the repository so the
existing backend databases remain untouched:

```powershell
$testRoot = Join-Path $env:TEMP ('fragments-first-backend-tests-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $testRoot | Out-Null
Set-Location $testRoot
$env:UPLOAD_DIR = Join-Path $testRoot 'uploads'
$env:REPORTS_DIR = Join-Path $testRoot 'reports'
python -m pytest 'E:\fragments_first\backend\tests' -q
```

## Current backend limits and integration dependencies

- PostgreSQL uses versioned Alembic migrations. See [cloud deployment](../DEPLOYMENT.md) for initialization and production settings.
- New cases default to no sharing consent. Patients explicitly grant
  `approved_only` sharing; broad `all_submitted` consent is not supported.
- Legacy broad grants and legacy grants without a matching current receipt are
  restricted to no sharing at startup and require patient re-consent. Existing
  case and narrative data is not deleted.
- Statement records persist original text, versions, draft/status fields, and
  approval metadata. Guided intake persists separately and is snapshotted for
  each reconstruction. Reconstruction stores uncertainty, missing information,
  the source mode, and validated original-narrative excerpts with exact spans.
  Timeline provenance is limited to supported source types.
- Grants and revocations increment `consent_version` and persist a
  versioned `ConsentReceipt` plus a content-free audit event.
  `GET /api/cases/{case_id}/consent/receipts` is patient-owner only.
- Professional access requires the assigned professional role, active and
  unexpired approved-only consent with a matching receipt version, and at least
  one patient-approved statement/reconstruction pair. Direct IDs, nested
  versions, claims, timeline events, case counts, and dashboard data apply the
  same source-version restrictions. Administrators do not bypass patient
  record authorization.
- Only the patient owner can change consent, assign a professional, update case
  metadata, approve/reject a reconstruction, or request a correction. Public
  registration always creates a patient account; client-supplied roles and
  patient/case IDs cannot grant privileges.
- Evidence, legacy verification/contradiction/investigation outputs, and
  legacy reports do not have sufficient medical approval provenance. They are
  unavailable to professionals. The patient owner can download a private PDF
  from Supporting Records. The export uses stored records and makes no new
  provider calls. The professional Reports view summarizes consent-scoped data.
- Consent expiry is recorded idempotently at application startup or the next
  authenticated case access after its expiry. There is no background expiry
  scheduler; deployments that require exact-time expiry notifications need
  scheduled infrastructure.
- Local SQLite uses `create_all()` and small idempotent compatibility updates. SQLite startup adds
  `consent_version`, creates the receipt table, restricts legacy broad/unreceipted
  grants, and records consent expiry when detected.
- Demo reconstruction is labeled and uses synthetic or patient-supplied text.
  Live provider errors are reported to the caller and never trigger demo output.
- Transcription is unavailable by default. When enabled, it requires explicit
  transcription consent and authenticated access; uploaded audio is not
  persisted.
- `GET /health` reports liveness and configured service metadata. `GET /ready`
  checks actual database connectivity. The frontend and backend response shapes should be
  contract-tested together; route availability alone does not guarantee
  compatibility.
- The API prefix is `/api`. There is no root `GET /api/reconstruction` route:
  reconstruction uses `/api/reconstruction/submit`,
  `/api/reconstruction/statement/{statement_id}`, and
  `/api/reconstruction/{reconstruction_id}`. `POST /api/statements` creates a
  statement; reads use `/api/statements/case/{case_id}` or
  `/api/statements/{statement_id}`. `/api/transcription/status` requires a
  bearer token. JSON login is `POST /api/auth/login`; the separate OAuth form
  route is `POST /api/auth/token`.
- The active frontend client and Vite proxy both use `/api`. A legacy, unused
  frontend helper defaults to `/api/v1`, and the old `NEXT_STEPS.md` mentions
  `/api/timeline/events` although the implemented route is
  `/api/timeline/event`. Those stale paths reproduce 404s; no historical
  request log was available to attribute every earlier 404 to a specific call.
- `LOCAL_DEMO_MODE` and `DEMO_MODE` must remain false outside isolated local
  development. Never configure a live provider key for the synthetic demo.

## Authorization and consent findings

- Public registration forces the patient role. Demo identities are only
  available when `LOCAL_DEMO_MODE=true`; this local-only switch is not a
  substitute for production authentication or authorization controls.
- Production settings reject insecure JWT fallback secrets, demo
  authentication/AI mode, wildcard CORS, and non-HTTPS frontend origins. The
  local `.env.example` contains no JWT secret or provider credentials.
