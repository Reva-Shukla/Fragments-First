from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
import uvicorn
import logging

from app.core.config import settings
from app.database.session import database_ready, init_db
from app.utils.file_storage import initialize_storage
from app.services.llm_service import llm_service, LLMServiceError
from app.services.transcription_service import TranscriptionError

# Import all API routers
from app.routes.auth import router as auth_router
from app.routes.users import router as users_router
from app.routes.cases import router as cases_router
from app.routes.statements import router as statements_router
from app.routes.reconstruction import router as reconstruction_router
from app.routes.claims import router as claims_router
from app.routes.evidence import router as evidence_router
from app.routes.verification import router as verification_router
from app.routes.contradictions import router as contradictions_router
from app.routes.timeline import router as timeline_router
from app.routes.investigations import router as investigations_router
from app.routes.reports import router as reports_router
from app.routes.transcription import router as transcription_router
from app.routes.audit_logs import router as audit_logs_router

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s"
)
logger = logging.getLogger("fragment_first.main")


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: Initialize DB tables
    logger.info("Initializing database tables...")
    init_db()
    initialize_storage()
    logger.info(f"LLM Provider: {settings.LLM_PROVIDER} (Demo Mode: {llm_service.is_demo_mode()})")
    yield
    # Shutdown logic if any
    logger.info("Shutting down Fragment First Backend...")


app = FastAPI(
    title=settings.PROJECT_NAME,
    description=(
        "Patient-history documentation and communication support. "
        "Organizes patient-reported narratives while preserving uncertainty; "
        "it does not provide diagnoses or treatment decisions."
    ),
    version=settings.VERSION,
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc"
)

# Configure CORS
origins = settings.FRONTEND_ORIGINS
if isinstance(origins, str):
    origins = [origins]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins if origins != ["*"] else ["*"],

    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# Structured LLM Error Handler — never exposes secrets, keys, or private statements
@app.exception_handler(LLMServiceError)
async def llm_exception_handler(request: Request, exc: LLMServiceError):
    logger.warning(
        "AI service error on %s %s (code=%s, status=%d)",
        request.method,
        request.url.path,
        exc.error_code,
        exc.status_code,
    )
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "detail": exc.safe_message,
            "error_code": exc.error_code,
            "ai_mode": "demo" if llm_service.is_demo_mode() else "live",
        }
    )


# Structured Transcription Error Handler — never exposes audio, transcripts, headers, or secrets
@app.exception_handler(TranscriptionError)
async def transcription_exception_handler(request: Request, exc: TranscriptionError):
    logger.warning(
        "Transcription error on %s %s (code=%s, status=%d, category=%s, provider_http_status=%s, model=%s)",
        request.method,
        request.url.path,
        exc.error_code,
        exc.status_code,
        exc.provider_error_category,
        exc.provider_http_status,
        exc.model,
    )
    payload = {
        "detail": exc.safe_message,
        "error_code": exc.error_code,
    }
    if exc.provider_error_category is not None:
        payload["provider_error_category"] = exc.provider_error_category
    if exc.provider_http_status is not None:
        payload["provider_http_status"] = exc.provider_http_status
    if exc.model is not None:
        payload["model"] = exc.model
    return JSONResponse(status_code=exc.status_code, content=payload)


@app.middleware("http")
async def prevent_sensitive_response_caching(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith(f"{settings.API_V1_STR}/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(RequestValidationError)
async def request_validation_handler(request: Request, exc: RequestValidationError):
    errors = [
        {field: error[field] for field in ("type", "loc", "msg")}
        for error in exc.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": errors})


# Global Exception Handler
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.error("Unhandled error processing %s %s (%s)", request.method, request.url.path, exc.__class__.__name__)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={
            "detail": "An internal server error occurred.",
            "error_type": exc.__class__.__name__
        }
    )


# Root & Health Check Endpoints
@app.get("/", tags=["System"])
def root():
    return {
        "project": settings.PROJECT_NAME,
        "version": settings.VERSION,
        "status": "operational",
        "demo_mode": llm_service.is_demo_mode(),
        "ai_mode": "demo" if llm_service.is_demo_mode() else "live",
        "documentation": "/docs",
        "ethical_framework": (
            "Patient-reported documentation; no diagnosis or treatment advice; "
            "synthetic demo examples are not clinical records."
        )
    }


@app.get("/health", tags=["System"])
def health_check():
    return {
        "status": "healthy",
        "llm_provider": settings.LLM_PROVIDER,
        "demo_mode": llm_service.is_demo_mode(),
        "ai_mode": "demo" if llm_service.is_demo_mode() else "live",
        "ai_configured": llm_service.is_configured(),
    }


@app.get("/ready", tags=["System"])
def readiness_check():
    if not database_ready():
        return JSONResponse(status_code=503, content={"status": "unready", "database": "unavailable"})
    return {"status": "ready", "database": "connected"}


# Include API Routers with /api prefix
app.include_router(auth_router, prefix=settings.API_V1_STR)
app.include_router(users_router, prefix=settings.API_V1_STR)
app.include_router(cases_router, prefix=settings.API_V1_STR)
app.include_router(statements_router, prefix=settings.API_V1_STR)
app.include_router(reconstruction_router, prefix=settings.API_V1_STR)
app.include_router(claims_router, prefix=settings.API_V1_STR)
app.include_router(evidence_router, prefix=settings.API_V1_STR)
app.include_router(verification_router, prefix=settings.API_V1_STR)
app.include_router(contradictions_router, prefix=settings.API_V1_STR)
app.include_router(timeline_router, prefix=settings.API_V1_STR)
app.include_router(investigations_router, prefix=settings.API_V1_STR)
app.include_router(reports_router, prefix=settings.API_V1_STR)
app.include_router(transcription_router, prefix=settings.API_V1_STR)
app.include_router(audit_logs_router, prefix=settings.API_V1_STR)


if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
