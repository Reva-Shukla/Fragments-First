# FRONTEND INTEGRATION GUIDE: FRAGMENT FIRST BACKEND

Welcome frontend engineers! This document contains everything you need to integrate your React/Vite frontend with the **Fragment First** backend API.

---

## 1. Quick Reference & Setup

- **Backend Base URL**: `http://localhost:8000`
- **Interactive Swagger Documentation**: [http://localhost:8000/docs](http://localhost:8000/docs)
- **ReDoc Interactive Docs**: [http://localhost:8000/redoc](http://localhost:8000/redoc)
- **Health Check**: `GET http://localhost:8000/health`
- **CORS Support**: Pre-configured for Vite default (`http://localhost:5173` and `http://127.0.0.1:5173`)

### Authentication Header
All authenticated requests must include the JWT bearer token in the `Authorization` header:
```http
Authorization: Bearer <your_access_token>
```

---

## 2. Axios / Fetch Client Setup

### Axios Instance Example (`api.js`):
```javascript
import axios from 'axios';

const api = axios.create({
  baseURL: 'http://localhost:8000/api',
  headers: {
    'Content-Type': 'application/json',
  },
});

// Automatic Bearer Token Interceptor
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export default api;
```

### Fetch Helper Example (`fetchClient.js`):
```javascript
const BASE_URL = 'http://localhost:8000/api';

export async function apiFetch(endpoint, options = {}) {
  const token = localStorage.getItem('token');
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  const response = await fetch(`${BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({ detail: 'Request failed' }));
    throw new Error(errorData.detail || `HTTP Error ${response.status}`);
  }

  return response.json();
}
```

---

## 3. Complete API Endpoint Catalog

---

### A. Authentication (`/api/auth`)

#### 1. Register User
- **Endpoint**: `POST /api/auth/register`
- **Auth**: None
- **Request Body**:
```json
{
  "email": "victim@example.com",
  "full_name": "Jane Doe",
  "password": "Password123!",
  "role": "victim" // "victim" | "investigator" | "admin"
}
```
- **Response (201 Created)**:
```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "bearer",
  "user": {
    "id": 1,
    "email": "victim@example.com",
    "full_name": "Jane Doe",
    "role": "victim",
    "is_active": true,
    "created_at": "2026-10-31T10:00:00Z",
    "updated_at": "2026-10-31T10:00:00Z"
  }
}
```

#### 2. JSON Login
- **Endpoint**: `POST /api/auth/login`
- **Auth**: None
- **Content-Type**: `application/json`
- **Request Body**:
```json
{
  "email": "victim@example.com",
  "password": "Password123!"
}
```
- **Response (200 OK)**:
```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "bearer",
  "user": {
    "id": 1,
    "email": "victim@example.com",
    "full_name": "Jane Doe",
    "role": "victim",
    "is_active": true
  }
}
```

#### 3. OAuth2 Token Login (Swagger UI / Form Data)
- **Endpoint**: `POST /api/auth/token`
- **Auth**: None
- **Content-Type**: `application/x-www-form-urlencoded`
- **Form Fields**:
  - `username`: Email address (e.g. `victim@example.com`)
  - `password`: Password
- **Usage**: Used automatically by Swagger UI's **Authorize** modal and standard OAuth2 password flow clients.
- **Response (200 OK)**: Same `TokenResponse` structure as JSON login.

#### 4. Current User Profile
- **Endpoint**: `GET /api/auth/me`
- **Auth**: Bearer Token
- **Response (200 OK)**: User profile object.

#### 5. Logout
- **Endpoint**: `POST /api/auth/logout`
- **Auth**: Bearer Token
- **Response (200 OK)**: `{"message": "Successfully logged out..."}`

---

### B. Users (`/api/users`)

- `GET /api/users/investigators` (Auth: Any authenticated user): Lists all registered investigators to populate assignment dropdowns.
- `GET /api/users` (Auth: Investigator/Admin): Lists all users.
- `GET /api/users/{id}` (Auth: Bearer Token): Get user profile.

---

### C. Cases (`/api/cases`)

#### 1. Create Case
- **Endpoint**: `POST /api/cases`
- **Auth**: Bearer Token
- **Request Body**:
```json
{
  "title": "Incident at Central Station",
  "description": "Fragmented notes following incident near exit 3",
  "victim_id": 1, // Optional if created by victim
  "investigator_id": 2 // Optional
}
```

#### 2. List Cases
- **Endpoint**: `GET /api/cases`
- **Auth**: Bearer Token
- **Behavior**: Victims receive only their cases; investigators receive all active cases.

#### 3. Get Case Details & Activity
- **Endpoint**: `GET /api/cases/{case_id}`
- **Response**: Includes statement count, evidence count, claim count, and recent audit activity.

#### 4. Update Case
- **Endpoint**: `PUT /api/cases/{case_id}`
- **Request Body**:
```json
{
  "title": "Updated Title",
  "status": "in_progress" // "open" | "in_progress" | "review" | "closed"
}
```

#### 5. Assign Investigator
- **Endpoint**: `PUT /api/cases/{case_id}/assign`
- **Request Body**: `{"investigator_id": 2}`

#### 6. Case Activity History
- **Endpoint**: `GET /api/cases/{case_id}/activity`
- **Response**: List of audit entries with timestamps and actions.

---

### D. Statements (`/api/statements`)

#### 1. Submit Fragmented Statement
- **Endpoint**: `POST /api/statements`
- **Auth**: Bearer Token
- **Request Body**:
```json
{
  "case_id": 1,
  "original_text": "dark jacket... maybe 9pm... someone ran into the alley... heard shout...",
  "is_draft": false,
  "audio_file_path": null
}
```
- **Response**: Permanently stored statement with version number 1.

#### 2. Get Case Statements
- **Endpoint**: `GET /api/statements/case/{case_id}`

#### 3. Update Statement / Draft
- **Endpoint**: `PUT /api/statements/{statement_id}`
- **Note**: If draft, updates draft directly. If already finalized, creates a new version to guarantee immutability of the original submission.

---

### E. AI Statement Reconstruction (`/api/reconstruction`)

#### 1. Submit Statement for Reconstruction
- **Endpoint**: `POST /api/reconstruction/submit`
- **Auth**: Bearer Token
- **Request Body**:
```json
{
  "statement_id": 1
}
```
- **Response (201 Created)**:

`ReconstructionResponse` returns `id`, `statement_id`, `case_id`,
`reconstructed_statement`, `unclear_portions`, `missing_information`,
`preserved_uncertainties`, `ai_source`, `requires_victim_review`,
`is_approved`, `victim_feedback`, `approved_at`, `created_at`, and `updated_at`.
`ai_source` identifies `live` output or a `demo` fallback. Demo output is synthetic
and must not be presented as a live model result.

#### 2. Victim Approval / Feedback
- **Endpoint**: `POST /api/reconstruction/{reconstruction_id}/approve`
- **Request Body**:
```json
{
  "is_approved": true,
  "feedback": "This accurately reflects my recollection."
}
```

#### 3. Request Corrections
- **Endpoint**: `POST /api/reconstruction/{reconstruction_id}/correct`
- **Request Body**:
```json
{
  "correction_notes": "Please specify that the jacket had reflective stripes."
}
```

#### Current frontend limits and backend contract needed for structured history

The current reconstruction response does not return structured symptoms, medical
history, medications, treatments, allergies, event-timeline entries, source-linked
excerpts, or clarification questions. The frontend displays only the narrative
and the three returned note arrays; it does not infer those missing fields from
the narrative. The separate case timeline endpoint is not attributed to a
specific reconstruction.

To support structured review, extend the reconstruction response additively with:

- Patient-reported items grouped by symptoms, medical history, medications,
  treatments, and allergies.
- For each item and event, provenance identifying the exact source statement
  version and a source span or excerpt. Define the offset unit if spans are used.
- Event descriptions with the patient's original temporal wording, its
  precision (exact, approximate, relative, or unknown), and a normalized date
  only when reliably resolved. Preserve the original wording.
- Optional clarification questions with their reason and source reference.

Only return content grounded in the source; absent or uncertain details must
remain absent or explicitly uncertain. These fields are not currently persisted
or returned by the backend.

Approval applies to a particular reconstruction and is separate from sharing
consent. A later reconstruction must not inherit an earlier reconstruction's
approval. The frontend does not treat approval as consent or clinical
verification; access control must remain enforced by the backend.

---

### F. Claim Extraction (`/api/claims`)

#### 1. Extract Factual Claims
- **Endpoint**: `POST /api/claims/extract`
- **Auth**: Bearer Token
- **Request Body**:
```json
{
  "statement_id": 1,
  "reconstruction_id": 1 // Optional
}
```
- **Response**:
```json
{
  "case_id": 1,
  "statement_id": 1,
  "claims": [
    {
      "id": 1,
      "claim_text": "An individual in a dark jacket ran toward the alley.",
      "original_excerpt": "someone ran into the alley...",
      "people": ["individual in dark jacket"],
      "locations": ["alley"],
      "times": ["approx 9:00 PM"],
      "uncertainty_notes": "Timing is approximate.",
      "is_approved": true
    }
  ],
  "total_claims": 1
}
```

#### 2. Get Case Claims
- **Endpoint**: `GET /api/claims/case/{case_id}`

---

### G. Evidence Management (`/api/evidence`)

#### 1. Upload Evidence File
- **Endpoint**: `POST /api/evidence/upload`
- **Auth**: Investigator / Admin (Bearer Token)
- **Content-Type**: `multipart/form-data`
- **Form Fields**:
  - `case_id`: `1` (integer)
  - `title`: `"Security Camera Footage"` (string, optional)
  - `file`: `<File object>` (PDF, DOCX, TXT, PNG, JPG, MP3, WAV)
- **Axios Upload Example**:
```javascript
const formData = new FormData();
formData.append('case_id', 1);
formData.append('title', 'Badge Access Log');
formData.append('file', fileInput.files[0]);

const response = await api.post('/evidence/upload', formData, {
  headers: { 'Content-Type': 'multipart/form-data' },
});
```

#### 2. List Case Evidence
- **Endpoint**: `GET /api/evidence/case/{case_id}`

#### 3. Download Raw Evidence File
- **Endpoint**: `GET /api/evidence/{evidence_id}/download`

---

### H. AI Claim Verification (`/api/verification`)

#### 1. Run Verification
- **Endpoint**: `POST /api/verification/run`
- **Auth**: Investigator / Admin
- **Request Body**:
```json
{
  "case_id": 1,
  "claim_ids": [] // Optional: specify claim IDs or leave empty for all claims
}
```
- **Response**:
```json
{
  "case_id": 1,
  "total_claims": 2,
  "supported_count": 1,
  "partially_supported_count": 0,
  "contradicted_count": 0,
  "unverified_count": 1,
  "verifications": [
    {
      "id": 1,
      "claim_id": 1,
      "case_id": 1,
      "status": "Supported", // "Supported" | "Partially Supported" | "Contradicted" | "Unverified"
      "explanation": "Security badge scan (Evidence ID 1) corroborates entry at 21:15.",
      "evidence_ids": [1],
      "limitations": ["Camera timestamp clock drift margin +/- 2 min."],
      "human_review_required": true,
      "is_reviewed": false
    }
  ]
}
```

#### 2. Investigator Review / Override
- **Endpoint**: `PUT /api/verification/{verification_id}/review`
- **Request Body**:
```json
{
  "status": "Supported",
  "reviewer_notes": "Corroborated by badge records."
}
```

---

### I. Contradiction Detection (`/api/contradictions`)

- **Run Detection**: `POST /api/contradictions/detect/{case_id}`
- **Retrieve**: `GET /api/contradictions/case/{case_id}`
- **Response**:
```json
{
  "case_id": 1,
  "contradictions": [
    {
      "contradiction_id": "DISC-A4F1",
      "conflicting_claim_ids": [1, 2],
      "source_references": ["Claim 1: 9:00 PM", "Claim 2: 1:00 AM"],
      "discrepancy_explanation": "Divergent reported timeframes across statement fragments.",
      "relevant_evidence_ids": [1],
      "uncertainties": ["Time references are approximate due to stress."],
      "human_review_required": true
    }
  ],
  "ethical_disclaimer": "Discrepancies indicate investigative divergence and must never be interpreted as victim deception."
}
```

---

### J. Timeline (`/api/timeline`)

- **Generate Timeline**: `POST /api/timeline/generate/{case_id}`
- **Get Timeline**: `GET /api/timeline/case/{case_id}`
- **Add Manual Event**: `POST /api/timeline/event`
  ```json
  {
    "case_id": 1,
    "description": "Witness 911 call logged.",
    "date_time_str": "21:04",
    "time_precision": "exact", // "exact" | "approximate" | "unknown"
    "source_type": "evidence",
    "is_uncertain": false
  }
  ```

---

### K. Investigation Hypotheses & Counterfactuals (`/api/investigations`)

- **Generate Alternative Hypotheses**: `POST /api/investigations/hypotheses`
  ```json
  { "case_id": 1, "focus_topic": "Vehicle movement" }
  ```
- **Run Counterfactual "What-If"**: `POST /api/investigations/counterfactual`
  ```json
  {
    "case_id": 1,
    "counterfactual_premise": "What if the suspect arrived by foot rather than vehicle?"
  }
  ```
  *(Note: Output has `is_counterfactual: true` and is isolated from the case timeline).*
- **Get Investigations**: `GET /api/investigations/case/{case_id}`

---

### L. PDF Report Generation (`/api/reports`)

#### 1. Generate Report
- **Endpoint**: `POST /api/reports/generate`
- **Request Body**:
```json
{
  "case_id": 1,
  "report_type": "full_investigation", // "full_investigation" | "executive_summary"
  "title": "Forensic Report - Central Station Incident"
}
```
- **Response**:
```json
{
  "id": 1,
  "case_id": 1,
  "generated_by": 2,
  "report_type": "full_investigation",
  "title": "Forensic Report - Central Station Incident",
  "file_path": "generated_reports/case_1_report_20261031.pdf",
  "download_url": "http://localhost:8000/api/reports/1/download",
  "created_at": "2026-10-31T10:45:00Z"
}
```

#### 2. Download Report
- **Endpoint**: `GET /api/reports/{report_id}/download`
- **Trigger direct browser download**:
```javascript
window.open(`http://localhost:8000/api/reports/${reportId}/download`, '_blank');
```

---

## 4. Error Handling & HTTP Status Codes

All errors return JSON in standard FastAPI format:
```json
{
  "detail": "Error description message"
}
```

Common status codes:
- `200 OK`: Request succeeded.
- `201 Created`: Resource successfully created.
- `400 Bad Request`: Validation failure or business logic error.
- `401 Unauthorized`: Invalid credentials or expired access token.
- `403 Forbidden`: Role or case-level permission denied.
- `404 Not Found`: Case, statement, evidence, or report not found.
- `413 Payload Too Large`: Uploaded file exceeds configured limit (default: 10MB).
- `500 Internal Server Error`: Server exception.

---

## 5. Active Medical Frontend Integration Status

This section is the current source of truth for the active React application in
`src/`. The endpoint catalog above includes reusable legacy capabilities and
examples; those examples are not medical product functionality.

| Area and active UI | Existing API contract | Remaining dependency and acceptance criteria |
|---|---|---|
| Patient and professional sign-in (`VictimLogin`, `VictimRegister`, `Login`, `AuthContext`) | `/api/auth/register`, `/api/auth/login`, `/api/auth/me`, `/api/auth/demo-session`, `/api/auth/demo-status` | Demo sessions are for local fictional data only. Production needs a supported account-provisioning and role-assignment policy. Acceptance: unauthorized roles cannot enter protected routes or retrieve records through APIs. |
| Patient narratives and reconstruction (`MyStatement`, `MySubmissions`, `ReconstructionComparison`) | `POST/PUT /api/statements`; `GET /api/statements/case/{case_id}` and `/api/statements/{id}`; `POST /api/reconstruction/submit`; `GET /api/reconstruction/statement/{statement_id}`; `POST /api/reconstruction/{id}/approve` and `/correct` | Structured symptoms/history/medications/treatments/allergies, event chronology, source-linked excerpts, and clarification questions are not returned today. Add these as source-grounded fields with source statement/version references, preserved patient wording, and explicit approximate/relative/unknown time precision. Acceptance: never infer missing facts or exact dates; preserve the original; record approval per reconstruction and keep it separate from clinical verification and sharing consent. |
| Sharing consent (`ConsentReceipts`, patient submission flow, professional record filtering) | `GET/PUT /api/cases/{case_id}/consent`; professional reads use case assignment and consent-scoped statement/reconstruction endpoints | The API supports `all_submitted` and `approved_only` scopes; the frontend cannot guarantee review-before-sharing when `all_submitted` is active. If review-before-sharing is required, enforce it server-side. Acceptance: drafts stay unavailable to assigned professionals, consent revocation/scope changes take effect on every read, and only assigned professionals with active consent see eligible submitted content. |
| Voice transcription (`MyStatement`) | `GET /api/transcription/status`; `POST /api/transcription/transcribe` | Production availability depends on a configured provider and explicit recording/transcription consent. Acceptance: the status endpoint reports real availability; disabled or failed transcription remains an error/unavailable state and does not imply a transcript was saved. |
| Patient dashboard and records (`VictimDashboard`, `MySubmissions`, `RedactionStudio`) | `GET /api/cases`; `GET /api/statements/case/{case_id}`; `GET /api/evidence/case/{case_id}`; consent endpoints above | Current seeded demo records include non-medical legacy scenarios. Replace them with clearly synthetic medical-history fixtures before presenting the demo as representative of patient care. Acceptance: displayed counts, dates, consent, and record status come from API data; absent fields remain unavailable; no real patient data is used in demo fixtures. Redaction remains a local prototype, not secure document redaction. |
| Professional workspace (`Dashboard`, `CaseManagement`, `StatementReview`, `EvidenceExplorer`, `ClaimVerification`, `TimelineAnalysis`) | `/api/cases`, `/api/cases/dashboard/stats`, `/api/statements/case/{case_id}`, `/api/reconstruction/statement/{statement_id}`, `/api/evidence/case/{case_id}`, `/api/claims/*`, `/api/verification/*`, `/api/contradictions/*`, `/api/timeline/case/{case_id}` | These views use returned records and disclose unavailable metadata. Keep backend authorization and consent filtering authoritative. Acceptance: no private drafts, fabricated metrics, confidence, verification, or source attribution; discrepancies are presented as clarification needs, not credibility or diagnostic judgments. |
| Reports and audit (`InvestigationReports`, `AuditLogs`) | Reports API: `POST /api/reports/generate`, `GET /api/reports/case/{case_id}`, `GET /api/reports/{id}`, `GET /api/reports/{id}/download`; audit: `GET /api/audit-logs` | The report page currently offers browser print/export rather than a medical report service. Any future server report must be designed for patient-reported documentation, preserve provenance/consent scope, and avoid unsupported forensic or clinical claims. Audit responses do not provide cryptographic integrity evidence; the UI correctly reports it as unavailable. |
| AI Transparency & Evaluation (`AiTransparency`) | No evaluation-results API or reproducible medical evaluation artifact is currently used. | Publish versioned synthetic examples/reference annotations, scoring protocol, baseline/model/prompt versions, held-out outcomes, and failures before displaying metrics. Acceptance: results are reproducible, use synthetic data only, and state that technical performance does not establish clinical effectiveness or diagnostic accuracy. |

### API routing and 404 investigation

The active client in `src/api/client.js` defaults to `/api`; Vite proxies that
prefix to `127.0.0.1:8000`, and the FastAPI application uses the same prefix.
The isolated local QA instance served the active endpoints successfully.
Earlier QA reproduced 404s for the stale paths `/api/v1/auth/demo-status` and
`/api/timeline/events`; the active paths are `/api/auth/demo-status` and
`POST /api/timeline/event`. The `/api/v1` helper in `src/services/api.js` is
unused by the active app. No historical request log was available to attribute
a specific prior 404; an unknown record/file ID can also correctly return 404.

`NEXT_STEPS.md` is an index to this integration matrix. Do not use the legacy
forensic roadmap examples above as medical implementation claims.
