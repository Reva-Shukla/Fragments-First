from typing import List
from sqlalchemy import func
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy.orm import Session

from app.core.security import get_current_user
from app.core.audit import create_audit_log
from app.database.session import get_db
from app.models.case import Case
from app.models.statement import Statement
from app.models.user import User
from app.schemas.statement import StatementCreate, StatementUpdate, StatementResponse, ReconstructionSimple
from app.routes.deps import check_case_access, check_statement_access

from app.services.patient_history_service import save_intake, validate_source
from app.services.public_demo import demo_scope, validate_demo_payload

router = APIRouter(prefix="/statements", tags=["Statements"])


def _serialize_statement(statement: Statement, current_user: User) -> StatementResponse:
    response = StatementResponse.model_validate(statement)
    if current_user.role == "investigator":
        response.patient_history = None
        response.reconstructions = [
            ReconstructionSimple.model_validate(reconstruction)
            for reconstruction in statement.reconstructions
            if (
                reconstruction.is_approved
                and reconstruction.statement_id == statement.id
                and reconstruction.case_id == statement.case_id
            )
        ]
    return response


@router.post("", response_model=StatementResponse, status_code=status.HTTP_201_CREATED)
def submit_statement(
    statement_in: StatementCreate,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Submits an original fragmented statement or saves a draft.
    The original statement text is permanently preserved and never overwritten.
    Professionals cannot author or modify patient statements.
    """
    if current_user.role != "victim":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the patient owner can author or submit patient statements."
        )

    validate_demo_payload(current_user, statement_in)
    if demo_scope(current_user) and statement_in.audio_file_path:
        raise HTTPException(403, "Audio storage is unavailable in the public demo.")
    case = db.query(Case).filter(Case.id == statement_in.case_id).first()
    if not case:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Case not found")

    check_case_access(case, current_user, write_access=True)

    # Determine version number for statements in this case
    version = _next_statement_version(db, case.id)

    statement = Statement(
        case_id=case.id,
        victim_id=case.victim_id,
        original_text=statement_in.original_text,
        is_draft=statement_in.is_draft,
        version=version,
        audio_file_path=statement_in.audio_file_path,
        status="draft" if statement_in.is_draft else "submitted"
    )
    db.add(statement)
    save_intake(db, statement, statement_in.patient_history)
    db.commit()
    db.refresh(statement)

    create_audit_log(
        db=db,
        action="STATEMENT_SUBMITTED" if not statement.is_draft else "STATEMENT_DRAFT_SAVED",
        target_type="Statement",
        target_id=statement.id,
        user_id=current_user.id,
        details=f"Statement ID {statement.id} version {version} ({'draft' if statement.is_draft else 'submitted'}) for case #{case.id}",
        ip_address=request.client.host if request.client else None
    )

    return statement


@router.get("/case/{case_id}", response_model=List[StatementResponse])
def get_case_statements(
    case_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Retrieves all statements recorded for a case.
    
    PRIVACY & ISOLATION ENFORCEMENT:
    Professionals receive only patient-approved narrative versions with an approved reconstruction.
    """
    case = db.query(Case).filter(Case.id == case_id).first()
    if not case:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Case not found")

    check_case_access(case, current_user)

    query = db.query(Statement).filter(
        Statement.case_id == case_id,
        Statement.victim_id == case.victim_id,
    )
    if current_user.role == "investigator":
        query = query.filter(
            Statement.is_draft.is_(False),
            Statement.status == "approved",
        )

    statements = query.order_by(Statement.version.asc()).all()
    if current_user.role == "investigator":
        return [
            _serialize_statement(statement, current_user)
            for statement in statements
            if _statement_is_shareable(statement)
        ]
    return [_serialize_statement(statement, current_user) for statement in statements]


@router.get("/{statement_id}", response_model=StatementResponse)
def get_statement(
    statement_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Retrieves a single statement by ID including historical reconstructions.
    
    PRIVACY & ISOLATION ENFORCEMENT:
    Direct-ID access applies the same version-level approval check as case listings.
    """
    statement = db.query(Statement).filter(Statement.id == statement_id).first()
    if not statement:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Statement not found")

    check_statement_access(statement, current_user)
    return _serialize_statement(statement, current_user)


@router.put("/{statement_id}", response_model=StatementResponse)
def update_statement(
    statement_id: int,
    statement_in: StatementUpdate,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Updates an in-progress draft statement.
    If the statement was already finalized/submitted, a new version is created to preserve immutability.
    Professionals cannot modify or author patient statements.
    """
    if current_user.role != "victim":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Professionals cannot edit or tamper with patient statements."
        )

    statement = db.query(Statement).filter(Statement.id == statement_id).first()
    if not statement:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Statement not found")

    check_case_access(statement.case, current_user, write_access=True)
    if statement.victim_id != current_user.id or statement.case.victim_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the patient owner can edit this narrative.")

    validate_demo_payload(current_user, statement_in)
    if statement.is_draft:
        # Can update draft directly
        if statement_in.original_text is not None:
            statement.original_text = statement_in.original_text
        if statement_in.is_draft is not None:
            statement.is_draft = statement_in.is_draft
            statement.status = "draft" if statement.is_draft else "submitted"
        if "patient_history" in statement_in.model_fields_set:
            save_intake(db, statement, statement_in.patient_history)
        elif statement.patient_history:
            history = statement.patient_history
            validate_source(statement.original_text, history.source_excerpt, history.source_span)
        db.commit()
        db.refresh(statement)
        return statement
    else:
        # Immutability requirement: create a new version rather than overwriting finalized statement
        new_version_num = _next_statement_version(db, statement.case_id)
        new_statement = Statement(
            case_id=statement.case_id,
            victim_id=statement.victim_id,
            original_text=statement_in.original_text or statement.original_text,
            is_draft=statement_in.is_draft if statement_in.is_draft is not None else False,
            version=new_version_num,
            status="draft" if statement_in.is_draft else "submitted"
        )
        db.add(new_statement)
        if "patient_history" in statement_in.model_fields_set:
            save_intake(db, new_statement, statement_in.patient_history)
        elif statement.patient_history:
            save_intake(db, new_statement, None, previous=statement.patient_history)
        db.commit()
        db.refresh(new_statement)

        create_audit_log(
            db=db,
            action="STATEMENT_NEW_VERSION_CREATED",
            target_type="Statement",
            target_id=new_statement.id,
            user_id=current_user.id,
            details=f"Created version {new_version_num} for case #{statement.case_id} to preserve original statement immutable",
            ip_address=request.client.host if request.client else None
        )
        return new_statement


def _next_statement_version(db: Session, case_id: int) -> int:
    latest = db.query(func.max(Statement.version)).filter(Statement.case_id == case_id).scalar()
    return (latest or 0) + 1


def _statement_is_shareable(statement: Statement) -> bool:
    return (
        not statement.is_draft
        and statement.status == "approved"
        and any(
            reconstruction.is_approved
            and reconstruction.statement_id == statement.id
            and reconstruction.case_id == statement.case_id
            for reconstruction in statement.reconstructions
        )
    )
