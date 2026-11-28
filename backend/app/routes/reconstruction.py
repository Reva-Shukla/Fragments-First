from datetime import datetime, timezone
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.core.audit import create_audit_log
from app.database.session import get_db
from app.models.case import Case
from app.models.statement import Statement
from app.models.reconstruction import Reconstruction
from app.models.user import User
from app.schemas.reconstruction import (
    ReconstructionRequest,
    ReconstructionApproval,
    ReconstructionCorrectionRequest,
    ReconstructionResponse
)
from app.services.reconstruction_service import reconstruction_service
from app.routes.deps import check_case_access, check_statement_access, check_reconstruction_access

from app.services.patient_history_service import intake_prompt, snapshot_intake
from app.services.public_demo import demo_scope, validate_demo_payload

from app.core.rate_limit import limit_processing

router = APIRouter(prefix="/reconstruction", tags=["Statement Reconstruction"])


def _serialize_reconstruction(reconstruction: Reconstruction, current_user: User) -> ReconstructionResponse:
    response = ReconstructionResponse.model_validate(reconstruction)
    if current_user.role == "investigator":
        response.victim_feedback = None
    return response


@router.post("/submit", dependencies=[Depends(limit_processing)], response_model=ReconstructionResponse, status_code=status.HTTP_201_CREATED)
def submit_for_reconstruction(
    recon_req: ReconstructionRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Submits a victim statement to the AI reconstruction pipeline.
    Reconstructs fragmented sentences into coherent language while strictly preserving uncertainty
    and refusing to hallucinate missing facts.
    """
    statement = db.query(Statement).filter(Statement.id == recon_req.statement_id).first()
    if not statement:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Statement not found")

    check_case_access(statement.case, current_user)
    if current_user.role != "victim" or current_user.id != statement.victim_id or current_user.id != statement.case.victim_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the patient owner can submit a narrative for reconstruction."
        )

    if statement.is_draft:
        raise HTTPException(409, "Submit the narrative before creating a reconstruction.")

    # Perform AI reconstruction (if live AI fails, raises LLMServiceError before touching DB)
    intake = intake_prompt(statement)
    llm_output = reconstruction_service.reconstruct(
        original_text=statement.original_text,
        **({"intake": intake} if intake else {}),
        **({"simulate": True} if demo_scope(current_user) else {}),
    )

    ai_source = llm_output.get("ai_source", "demo")

    reconstruction = Reconstruction(
        statement_id=statement.id,
        case_id=statement.case_id,
        reconstructed_statement=llm_output.get("reconstructed_statement", ""),
        unclear_portions=llm_output.get("unclear_portions", []),
        missing_information=llm_output.get("missing_information", []),
        preserved_uncertainties=llm_output.get("preserved_uncertainties", []),
        narrative_sources=llm_output.get("narrative_sources"),
        ai_source=ai_source,
        requires_victim_review=True,
        is_approved=False
    )
    db.add(reconstruction)
    snapshot_intake(db, statement, reconstruction)
    db.commit()
    db.refresh(reconstruction)

    create_audit_log(
        db=db,
        action="STATEMENT_RECONSTRUCTED",
        target_type="Reconstruction",
        target_id=reconstruction.id,
        user_id=current_user.id,
        details=f"Generated AI reconstruction #{reconstruction.id} for statement #{statement.id} (source={ai_source})",
        ip_address=request.client.host if request.client else None
    )

    return reconstruction


@router.get("/case/{case_id}", response_model=List[ReconstructionResponse])
def get_case_reconstructions(
    case_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Retrieves reconstructions for a case, enforcing patient consent scope and draft isolation."""
    case = db.query(Case).filter(Case.id == case_id).first()
    if not case:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Case not found")

    check_case_access(case, current_user)

    query = db.query(Reconstruction).join(
        Statement,
        Reconstruction.statement_id == Statement.id,
    ).filter(
        Reconstruction.case_id == case_id,
        Reconstruction.statement_id == Statement.id,
        Statement.case_id == case_id,
        Statement.victim_id == case.victim_id,
    )
    if current_user.role == "investigator":
        query = query.filter(
            Statement.is_draft.is_(False),
            Statement.status == "approved",
            Reconstruction.is_approved.is_(True),
        )

    reconstructions = query.order_by(Reconstruction.created_at.desc()).all()
    return [_serialize_reconstruction(item, current_user) for item in reconstructions]


@router.get("/{reconstruction_id}", response_model=ReconstructionResponse)
def get_reconstruction(
    reconstruction_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Views an individual statement reconstruction."""
    reconstruction = db.query(Reconstruction).filter(Reconstruction.id == reconstruction_id).first()
    if not reconstruction:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reconstruction not found")

    check_reconstruction_access(reconstruction, current_user)

    return _serialize_reconstruction(reconstruction, current_user)


@router.get("/statement/{statement_id}", response_model=List[ReconstructionResponse])
def get_statement_reconstructions(
    statement_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Retrieves all previous reconstructions generated for a specific statement."""
    statement = db.query(Statement).filter(Statement.id == statement_id).first()
    if not statement:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Statement not found")

    check_statement_access(statement, current_user)

    query = db.query(Reconstruction).filter(
        Reconstruction.statement_id == statement_id,
        Reconstruction.case_id == statement.case_id,
    )
    if current_user.role == "investigator":
        query = query.filter(Reconstruction.is_approved.is_(True))

    reconstructions = query.order_by(Reconstruction.created_at.desc()).all()
    return [_serialize_reconstruction(item, current_user) for item in reconstructions]


@router.post("/{reconstruction_id}/approve", response_model=ReconstructionResponse)
def approve_reconstruction(
    reconstruction_id: int,
    approval: ReconstructionApproval,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Victim approval/rejection endpoint.
    Ethical requirement: Reconstructed statements MUST have victim review before being treated as approved.
    Professionals cannot approve reconstructions on behalf of patients.
    """
    reconstruction = db.query(Reconstruction).filter(Reconstruction.id == reconstruction_id).first()
    if not reconstruction:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reconstruction not found")

    case = reconstruction.statement.case
    check_case_access(case, current_user, write_access=True)

    if current_user.role != "victim" or current_user.id != reconstruction.statement.victim_id or case.victim_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: Only the patient author can approve or reject narrative reconstructions."
        )

    if reconstruction.statement.is_draft or reconstruction.case_id != reconstruction.statement.case_id:
        raise HTTPException(409, "This reconstruction does not reference a finalized narrative.")

    validate_demo_payload(current_user, approval)
    reconstruction.is_approved = approval.is_approved
    reconstruction.victim_feedback = approval.feedback
    if approval.is_approved:
        reconstruction.approved_at = datetime.now(timezone.utc)
        reconstruction.statement.status = "approved"
    else:
        reconstruction.approved_at = None
        another_approved = (
            db.query(Reconstruction.id)
            .filter(
                Reconstruction.statement_id == reconstruction.statement_id,
                Reconstruction.id != reconstruction.id,
                Reconstruction.is_approved.is_(True),
            )
            .first()
        )
        if not another_approved:
            reconstruction.statement.status = "submitted"

    db.commit()
    db.refresh(reconstruction)

    create_audit_log(
        db=db,
        action="RECONSTRUCTION_APPROVED" if approval.is_approved else "RECONSTRUCTION_DISAPPROVED",
        target_type="Reconstruction",
        target_id=reconstruction.id,
        user_id=current_user.id,
        details=f"Reconstruction #{reconstruction.id} approval status set to {approval.is_approved}",
        ip_address=request.client.host if request.client else None
    )

    return reconstruction


@router.post("/{reconstruction_id}/correct", dependencies=[Depends(limit_processing)], response_model=ReconstructionResponse)
def request_reconstruction_correction(
    reconstruction_id: int,
    correction: ReconstructionCorrectionRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Allows the victim or authorized lawyer to request corrections.
    Re-runs reconstruction with feedback, producing a new Reconstruction record.
    Professionals cannot modify or author patient statement corrections directly.
    """
    old_recon = db.query(Reconstruction).filter(Reconstruction.id == reconstruction_id).first()
    if not old_recon:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reconstruction not found")

    statement = old_recon.statement
    check_case_access(statement.case, current_user, write_access=True)

    if current_user.role != "victim" or current_user.id != statement.victim_id or statement.case.victim_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: Only the patient author can request corrections to narrative reconstructions."
        )

    # Re-run LLM reconstruction taking user correction notes into account
    # (If live AI fails, raises LLMServiceError before modifying or creating any DB row)
    if statement.is_draft or old_recon.case_id != statement.case_id:
        raise HTTPException(409, "This reconstruction does not reference a finalized narrative.")
    validate_demo_payload(current_user, correction)
    intake = intake_prompt(statement)
    llm_output = reconstruction_service.reconstruct(
        original_text=statement.original_text,
        correction_feedback=correction.correction_notes,
        **({"intake": intake} if intake else {}),
        **({"simulate": True} if demo_scope(current_user) else {}),
    )

    ai_source = llm_output.get("ai_source", "demo")

    new_recon = Reconstruction(
        statement_id=statement.id,
        case_id=statement.case_id,
        reconstructed_statement=llm_output.get("reconstructed_statement", ""),
        unclear_portions=llm_output.get("unclear_portions", []),
        missing_information=llm_output.get("missing_information", []),
        preserved_uncertainties=llm_output.get("preserved_uncertainties", []),
        narrative_sources=llm_output.get("narrative_sources"),
        ai_source=ai_source,
        requires_victim_review=True,
        is_approved=False,
        victim_feedback=f"Requested correction: {correction.correction_notes}"
    )
    db.add(new_recon)
    snapshot_intake(db, statement, new_recon)
    db.commit()
    db.refresh(new_recon)

    create_audit_log(
        db=db,
        action="RECONSTRUCTION_CORRECTION_REQUESTED",
        target_type="Reconstruction",
        target_id=new_recon.id,
        user_id=current_user.id,
        details=f"Created revised reconstruction #{new_recon.id} with correction notes (source={ai_source})",
        ip_address=request.client.host if request.client else None
    )

    return new_recon
