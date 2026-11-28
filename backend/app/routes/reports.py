from typing import List
from tempfile import TemporaryFile
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, status, Request
from fastapi.responses import FileResponse
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.security import get_current_user, require_roles
from app.core.audit import create_audit_log
from app.database.session import get_db
from app.models.case import Case
from app.models.statement import Statement
from app.models.reconstruction import Reconstruction
from app.models.claim import Claim
from app.models.evidence import Evidence
from app.models.verification import Verification
from app.models.timeline import Event
from app.models.investigation import Investigation
from app.models.report import Report
from app.models.user import User
from app.schemas.report import ReportGenerateRequest, ReportResponse
from app.services.report_service import report_service
from app.routes.deps import require_patient_owner

from app.core.config import settings
from app.core.rate_limit import limit_processing
from app.utils.file_storage import sanitize_filename, stored_file
from app.services.binary_storage import (
    DATABASE_PREFIX, FILE_LIMIT, add_binary_file, binary_download, check_file_size, read_binary_file,
)

router = APIRouter(prefix="/reports", tags=["Reports"])


def report_rows(query, *text_fields):
    if settings.STORAGE_BACKEND == "database":
        # Check aggregate sizes before materializing source records and rendering a PDF.
        stats = query.order_by(None).with_entities(func.count(), *(
            func.coalesce(func.sum(func.length(field)), 0) for field in text_fields
        )).one()
        if stats[0] > 100 or any(length > 256_000 for length in stats[1:]):
            raise HTTPException(413, "This health history is too large to export in database storage mode.")
    return query.all()


@router.post("/generate", dependencies=[Depends(limit_processing)], response_model=ReportResponse, status_code=status.HTTP_201_CREATED)
def generate_report(
    rep_req: ReportGenerateRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(["victim"]))
):
    """
    Generates an owner-only PDF from stored records without calling an AI provider.
    """
    case = db.query(Case).filter(Case.id == rep_req.case_id).first()
    if not case:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Case not found")

    require_patient_owner(case, current_user, "Report")

    # Gather case entities
    statements = report_rows(db.query(Statement).filter(
        Statement.case_id == case.id,
        Statement.victim_id == current_user.id,
        Statement.is_draft.is_(False),
    ), Statement.original_text)
    reconstructions = report_rows(db.query(Reconstruction).filter(
        Reconstruction.case_id == case.id,
        Reconstruction.statement_id.in_([statement.id for statement in statements]),
        Reconstruction.is_approved.is_(True),
    ), Reconstruction.reconstructed_statement)
    claims = report_rows(db.query(Claim).filter(Claim.case_id == case.id), Claim.claim_text)
    evidence_items = report_rows(db.query(Evidence).filter(Evidence.case_id == case.id), Evidence.extracted_text)
    verifications = report_rows(db.query(Verification).filter(Verification.case_id == case.id), Verification.explanation)
    events = report_rows(db.query(Event).filter(Event.case_id == case.id).order_by(Event.id.asc()), Event.description)
    investigations = report_rows(db.query(Investigation).filter(Investigation.case_id == case.id), Investigation.hypothesis_text)

    case_dict = {
        "id": case.id,
        "title": case.title,
        "description": case.description,
        "status": case.status,
        "victim_id": case.victim_id,
        "investigator_id": case.investigator_id
    }

    report_title = rep_req.title or f"Patient History - {case.title}"

    report_arguments = dict(
        case_data=case_dict,
        original_statements=[{"id": s.id, "version": s.version, "original_text": s.original_text} for s in statements],
        approved_reconstructions=[{
            "id": r.id,
            "reconstructed_statement": r.reconstructed_statement,
            "preserved_uncertainties": r.preserved_uncertainties,
            "is_approved": r.is_approved
        } for r in reconstructions],
        claims=[{
            "id": c.id,
            "claim_text": c.claim_text,
            "people": c.people,
            "locations": c.locations,
            "times": c.times,
            "uncertainty_notes": c.uncertainty_notes
        } for c in claims],
        evidence_items=[{
            "id": e.id,
            "filename": e.filename,
            "original_filename": e.original_filename,
            "file_type": e.file_type,
            "extracted_text": e.extracted_text
        } for e in evidence_items],
        verifications=[{
            "claim_id": v.claim_id,
            "status": v.status,
            "explanation": v.explanation,
            "evidence_ids": v.evidence_ids,
            "limitations": v.limitations
        } for v in verifications],
        contradictions=[],
        timeline_events=[{
            "date_time_str": ev.date_time_str,
            "time_precision": ev.time_precision,
            "description": ev.description
        } for ev in events],
        investigations=[{
            "label": inv.label,
            "hypothesis_text": inv.hypothesis_text,
            "assumptions": inv.assumptions,
            "missing_information": inv.missing_information,
            "is_counterfactual": inv.is_counterfactual
        } for inv in investigations]
    )

    content = None
    if settings.STORAGE_BACKEND == "database":
        with TemporaryFile() as scratch:
            filename = report_service.generate_pdf_report(**report_arguments, output=scratch)
            scratch.seek(0)
            content = scratch.read(FILE_LIMIT + 1)
        check_file_size(len(content))
        pdf_path = DATABASE_PREFIX + filename
    else:
        pdf_path = report_service.generate_pdf_report(**report_arguments)

    report_record = Report(
        case_id=case.id,
        generated_by=current_user.id,
        report_type=rep_req.report_type,
        title=report_title,
        file_path=pdf_path
    )
    db.add(report_record)
    try:
        if content is not None:
            db.flush()
            add_binary_file(db, owner_id=current_user.id, content=content, report_id=report_record.id)
        db.commit()
    except Exception:
        db.rollback()
        if content is None:
            Path(pdf_path).unlink(missing_ok=True)
        raise
    db.refresh(report_record)

    create_audit_log(
        db=db,
        action="REPORT_GENERATED",
        target_type="Report",
        target_id=report_record.id,
        user_id=current_user.id,
        details=f"Generated PDF investigation report #{report_record.id} for case #{case.id}",
        ip_address=request.client.host if request.client else None
    )

    download_url = f"{settings.API_V1_STR}/reports/{report_record.id}/download"

    return ReportResponse(
        id=report_record.id,
        case_id=report_record.case_id,
        generated_by=report_record.generated_by,
        report_type=report_record.report_type,
        title=report_record.title,
        download_url=download_url,
        created_at=report_record.created_at
    )


@router.get("/case/{case_id}", response_model=List[ReportResponse])
def get_case_reports(
    case_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Lists all PDF reports generated for a case."""
    case = db.query(Case).filter(Case.id == case_id).first()
    if not case:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Case not found")

    require_patient_owner(case, current_user, "Report")

    reports = db.query(Report).filter(Report.case_id == case_id).order_by(Report.created_at.desc()).all()
    results = []
    for r in reports:
        resp = ReportResponse(
            id=r.id,
            case_id=r.case_id,
            generated_by=r.generated_by,
            report_type=r.report_type,
            title=r.title,
            download_url=f"{settings.API_V1_STR}/reports/{r.id}/download",
            created_at=r.created_at
        )
        results.append(resp)
    return results


@router.get("/{report_id}/download")
def download_report(
    report_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Downloads a generated PDF report."""
    report = db.query(Report).filter(Report.id == report_id).first()
    if not report:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found")

    require_patient_owner(report.case, current_user, "Report", report.id)

    if report.file_path.startswith(DATABASE_PREFIX):
        content = read_binary_file(db, owner_id=current_user.id, report_id=report.id)
        filename = sanitize_filename(report.file_path.removeprefix(DATABASE_PREFIX))
        response = binary_download(content, filename, "application/pdf")
    else:
        path = stored_file(report.file_path, settings.REPORTS_DIR)
        response = FileResponse(path, filename=path.name, media_type="application/pdf")

    create_audit_log(
        db=db,
        action="REPORT_DOWNLOADED",
        target_type="Report",
        target_id=report.id,
        user_id=current_user.id,
        details=f"Downloaded report #{report.id}",
        ip_address=request.client.host if request.client else None
    )

    return response
