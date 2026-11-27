# Fragments First backend

The FastAPI backend supports patient-history documentation and communication. It
does not provide diagnosis or treatment decisions. Demo histories are synthetic
and are not clinical records.

## Local setup

Use Python 3.9 or later. From the repository root in PowerShell:

```powershell
python -m venv backend\.venv
backend\.venv\Scripts\Activate.ps1
python -m pip install -r backend\requirements.txt
if (-not (Test-Path -LiteralPath 'backend\.env')) {
    Copy-Item backend\.env.example backend\.env
}
```

`backend\.env` is ignored by Git. Keep provider keys and secrets there, never in
source files or logs. Defaults keep local demo login, AI demo responses, and
transcription disabled. Do not configure production or shared environments for
the local demo.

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
the isolated local database. The corresponding synthetic accounts are
`patient.demo@example.com` and `professional.demo@example.com`; these reserved
example addresses are not real accounts.
Older databases may still contain legacy demo records. The seeder does not
delete or rewrite existing rows; use the fresh isolated database above rather
than pointing this demo at an existing database.

Create the schema and seed the three fictional histories:

```powershell
python -m app.database.demo_seed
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

- Schema creation and small SQLite compatibility migrations run at startup;
  there is no versioned Alembic migration history.
- Case consent fields default to broad `all_submitted` access without expiry.
  The synthetic seed explicitly uses approved-only, private, or revoked states;
  production defaults and consent policy were not changed in this audit.
- Admin access bypasses case-consent checks. Case update and assignment routes
  have authorization gaps that need a separate policy review.
- Statement records persist original text, versions, draft/status fields, and
  approval metadata. Reconstruction persists a text plus uncertainty/missing
  arrays and an `ai_source` label, but not structured clinical fields or source
  spans. Timeline `source_id` is not linked to a statement version.
- Consent is stored as current case fields, not as versioned consent receipts.
  The API does not enforce a general review-before-sharing sequence.
- The reconstruction demo fallback contains generic non-medical missing-context
  wording. It is labeled demo output; do not treat it as a medical result.
- Transcription is unavailable by default. When enabled, it requires explicit
  transcription consent and authenticated access; uploaded audio is not
  persisted.
- `GET /health` reports configured service metadata, not a fresh database
  connectivity probe. The frontend and backend response shapes should be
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
- The dashboard stats response still includes investigation-era verification
  and evidence metrics. It should not be presented as clinical or medical
  evaluation data.
- `LOCAL_DEMO_MODE` and `DEMO_MODE` must remain false outside isolated local
  development. Never configure a live provider key for the synthetic demo.

## Authorization and consent findings

- `CaseCreate` and the database model default omitted consent to granted
  `all_submitted` access with no expiry. Do not rely on those defaults for a
  new medical consent policy; callers must currently provide explicit values.
- Assigned professionals are checked against assignment and current case
  consent. Admins bypass those checks, including consent checks.
- `PUT /api/cases/{case_id}` allows a case owner or assigned professional to
  update fields including case status and investigator assignment.
  `PUT /api/cases/{case_id}/assign` accepts investigator callers without first
  verifying that they are assigned to that case.
- Public registration forces the `victim` role. Demo identities are only
  available when `LOCAL_DEMO_MODE=true`; this local-only switch is not a
  substitute for production authentication or authorization controls.
- The configuration contains a hardcoded fallback JWT signing key and
  code-level demo password defaults. Set a unique `SECRET_KEY` and override
  both demo passwords in local environment configuration before enabling a
  demo; production deployments must supply their own secrets.
