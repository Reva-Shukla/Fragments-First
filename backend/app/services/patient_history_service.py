from fastapi import HTTPException

from app.models.patient_history import PatientHistory
from app.schemas.patient_history import HISTORY_FIELDS


def validate_source(text, excerpt, span):
    if excerpt is None:
        return
    if not 0 <= span["start"] < span["end"] <= len(text) or text[span["start"]:span["end"]] != excerpt:
        raise HTTPException(422, "History source excerpt must match its span in the original narrative.")


def save_intake(db, statement, history, previous=None):
    current = statement.patient_history
    values = history.model_dump() if history is not None else None
    if previous is not None:
        values = {field: getattr(previous, field) for field in HISTORY_FIELDS}
    if values is None:
        if current is not None:
            statement.patient_histories.remove(current)
        return
    validate_source(statement.original_text, values["source_excerpt"], values["source_span"])
    if current is None:
        db.add(PatientHistory(statement=statement, version=statement.version, **values))
    else:
        for field, value in values.items():
            setattr(current, field, value)


def snapshot_intake(db, statement, reconstruction):
    source = statement.patient_history
    if source is not None:
        db.add(PatientHistory(
            statement=statement,
            reconstruction=reconstruction,
            version=source.version,
            **{field: getattr(source, field) for field in HISTORY_FIELDS},
        ))


def intake_prompt(statement):
    source = statement.patient_history
    if source is None:
        return None
    return {
        entry_field: getattr(source, entry_field)
        for entry_field in HISTORY_FIELDS[:7]
        if getattr(source, entry_field)
    }
