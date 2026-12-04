# Fragments First

### Your words matter. Even the broken ones.

A trauma-informed, AI-assisted medical documentation platform that transforms fragmented patient narratives into structured medical histories while preserving uncertainty, privacy and patient autonomy.

**[Live Application](https://fragments-first.vercel.app) | [Video Demonstration](https://www.youtube.com/watch?v=0QvGvXB5W50)**

Built for the AI for Medicine Hackathon 2026.

---

## The Problem

Medical documentation often assumes that patients can recall events clearly, organize them chronologically and communicate their experiences without difficulty.

For individuals experiencing distress, trauma or uncertainty, this can be challenging.

Fragments First explores a patient-centered alternative: instead of expecting patients to adapt to medical documentation, we make documentation adapt to the patient.

Our identity draws inspiration from Kintsugi, the Japanese art of repairing broken pottery with gold, reflecting the importance of preserving fragmented stories rather than discarding them.

## Our Approach

**Express → Clarify → Reconstruct → Review → Share**

| Stage | Purpose |
|---|---|
| Express | Capture experiences through written or voice-assisted input. |
| Clarify | Gather context through flexible, guided questions. |
| Reconstruct | Organize fragmented narratives using AI assistance. |
| Review | Compare original and reconstructed information and obtain patient approval. |
| Share | Enable consent-controlled access for assigned professionals. |

## Key Features

### Patient Workspace

- Personal medical narratives and private drafts
- Guided history intake
- Voice-assisted documentation
- Gemini-powered narrative reconstruction
- Original and reconstructed narrative comparison
- Source grounding and uncertainty preservation
- Supporting medical records
- Reconstruction-specific approval
- Consent management and access revocation

### Professional Workspace

- Assigned patient records
- Patient-approved medical histories
- Structured narrative review
- Source-grounded information
- Documentation and reporting
- Audit trails and accountability

## System Architecture

```mermaid
flowchart TD
    P[Patient Portal] --> F[React Frontend]
    H[Professional Portal] --> F
    F --> B[FastAPI Backend]
    B --> S[Authentication and Authorization]
    B --> C[Consent and Approval Validation]
    B --> A[AI Processing Layer]
    B --> D[SQLAlchemy]
    A --> G[Google Gemini]
    D --> DB[(PostgreSQL)]
    B --> L[Audit Logging]
```

The architecture separates presentation, application logic, AI processing, authorization and persistent storage.

Patient approval applies to an individual reconstruction version. Professional access additionally requires assignment and active, unexpired consent.

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React, JavaScript, Vite, HTML, CSS |
| Backend | Python, FastAPI, REST APIs |
| AI | Google Gemini |
| Database | PostgreSQL, Neon |
| ORM and migrations | SQLAlchemy, Alembic |
| Authentication | JWT |
| Testing | Pytest |
| Deployment | Vercel, Render |

## Live Demonstration

Visit https://fragments-first.vercel.app and select the Patient Demo or Professional Demo.

The public demonstration provides isolated sessions using synthetic patient information and a dedicated demo database.

- Temporary paired patient and professional sessions
- Consent-aware professional access
- Synthetic medical histories
- Simulated AI responses
- Session isolation from the primary application database

Certain live capabilities, including transcription and file handling, are restricted in the public demo.

The hosted backend may require additional startup time after inactivity.

**Do not enter real or sensitive medical information into the public demonstration.**

## Local Development

### Prerequisites

- Python 3.13
- Node.js 24
- npm
- Git
- Gemini API key for live AI functionality

### 1. Clone the repository

```powershell
git clone https://github.com/Reva-Shukla/Fragments-First.git
cd Fragments-First
```

### 2. Install dependencies

Run from the repository root:

```powershell
npm ci
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade "pip>=26.2"
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt -c backend/requirements.lock
Copy-Item backend/.env.example backend/.env
```

The Python dependency lock records verified Windows/Python 3.13 versions. Audit the resolved environment separately when deploying on another platform.

### 3. Configure environment variables

Configure the ignored `backend/.env` file using the provided environment template.

- `SECRET_KEY`: Unique, high-entropy authentication secret.
- `GEMINI_API_KEY`: Required for live Gemini functionality.
- `DEMO_MODE=false`: Enables normal operation rather than simulated AI.
- `TRANSCRIPTION_PROVIDER=gemini`: Enables Gemini-based voice transcription.

Follow the deployment documentation for PostgreSQL configuration, frontend origins and isolated public demo settings.

Never commit API keys, database credentials or environment files.

### 4. Start the backend

```powershell
.\.venv\Scripts\python.exe -m uvicorn main:app --app-dir backend --host 127.0.0.1 --port 8000
```

### 5. Start the frontend

In a separate terminal:

```powershell
npm run dev -- --host 127.0.0.1
```

| Service | Address |
|---|---|
| Frontend | http://127.0.0.1:5173 |
| Backend | http://127.0.0.1:8000 |
| API documentation | http://127.0.0.1:8000/docs |
| Health endpoint | http://127.0.0.1:8000/health |

The root Vite application is the current medical edition. The separate `frontend/` directory is a legacy frontend.

## Security and Privacy

Fragments First implements layered access controls:

- JWT-based authentication
- Role-based authorization
- Professional assignment verification
- Active and unexpired consent validation
- Reconstruction-specific patient approval
- Consent receipts and audit events
- Access revocation
- Isolated public demo sessions

Private drafts, supporting uploads and archived PDFs remain patient-only.

Revocation blocks subsequent protected API requests. Logout clears browser session state; previously copied bearer tokens may remain valid until expiration unless the account is disabled or the signing key is rotated.

These controls support privacy but do not constitute regulatory certification or a comprehensive security audit.

## Evaluation and Testing

Fragments First distinguishes software correctness from AI reconstruction quality and clinical effectiveness.

### Software Verification

Backend regression tests cover application behavior, authentication, authorization, consent enforcement and demo-session isolation.

Frontend linting and production builds are used to verify application integrity.

```powershell
npm run lint
npm run build
```

Run backend tests from a disposable working directory because the suite recreates a local test database and writes synthetic files.

```powershell
python -m pytest /path/to/backend/tests
```

### AI Reconstruction

Live reconstruction has undergone functional testing.

The reconstruction pipeline preserves the original narrative, supports source grounding and requires patient review before approved information becomes available to professionals.

Our reconstruction quality evaluation framework considers:

| Metric | Measurement |
|---|---|
| Factual consistency | Proportion of reconstructed claims supported by the original narrative |
| Information completeness | Proportion of relevant source facts retained |
| Unsupported additions | Number of unsupported claims per reconstruction |
| Uncertainty preservation | Proportion of uncertain source details correctly retained |
| Chronological accuracy | Proportion of known temporal relationships correctly represented |

Exact source quotations alone do not establish medical accuracy.

Functional testing does not establish clinical effectiveness. Quantitative reconstruction results and formal clinical validation are not claimed without documented evidence.

## Responsible AI

Fragments First supports documentation and communication. It does not:

- Diagnose medical conditions
- Recommend treatment or medication
- Replace professional medical judgment
- Guarantee the clinical accuracy of AI-generated information

Patients retain control over reconstruction approval and sharing decisions.

The AI Transparency and Evaluation page explains the intended use, limitations and evaluation framework.

## Who Benefits, and Who Could Be Harmed

### Potential Benefits

Patients who experience difficulty communicating medical histories may benefit from flexible narrative input and guided clarification.

Healthcare professionals may benefit from reviewing organized, patient-approved histories alongside original accounts.

### Potential Harms

AI-generated summaries may omit important information, introduce unsupported details or misrepresent uncertain events.

Sensitive narratives may also create privacy risks if accessed or shared inappropriately. Patients with limited digital access or language barriers may face additional challenges.

### Mitigation

Fragments First preserves original narratives, requires human review, separates approval from sharing consent and enforces backend access restrictions.

These safeguards reduce certain risks but cannot eliminate them. Clinical validation, accessibility evaluation and independent security assessment remain necessary before real-world medical deployment.

## Deployment

The application is deployed using:

- Vercel — frontend
- Render — FastAPI backend
- Neon — PostgreSQL databases

For cloud configuration, database migrations and operational requirements, refer to:

- [Cloud Deployment Guide](DEPLOYMENT.md)
- [Backend Setup and API Documentation](backend/README.md)

Production deployment requires HTTPS, explicit frontend origins, secure authentication secrets, private storage, database backups and appropriate request and abuse limits.

Local demo flags and public demo configuration must remain distinct.

## Roadmap

Our next priorities include:

- Quantitative evaluation using held-out synthetic narratives
- Comparison against a non-AI documentation baseline
- Healthcare professional feedback
- Improved multilingual accessibility
- Further security and privacy evaluation
- Clinical usability and safety assessment

## Team

- Reva Shukla
- Jiya Anand
- Manan Khandelwal
- Kalash Watts

## AI Disclosure

Google Gemini is integrated into the AI-assisted documentation workflow.

AI-assisted development tools were used during implementation, debugging and documentation. The project demonstration uses AI-generated narration, and the project thumbnail uses AI-generated artwork.

## Disclaimer

Fragments First is a research and educational prototype. It has no established clinical validation and is not intended for independent medical decision-making.

---

*Because even when memories are fragmented, every patient's story deserves to be heard.*
