from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class HistoryEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    prompt: str = Field(min_length=1, max_length=300)
    answer: str = Field(min_length=1, max_length=5000)
    temporal_precision: Literal["unknown", "approximate"] | None = None

    @field_validator("answer")
    @classmethod
    def require_answer(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("An answer must contain text")
        return value


class SourceSpan(BaseModel):
    start: int = Field(ge=0)
    end: int = Field(gt=0)


class NarrativeSource(BaseModel):
    model_config = ConfigDict(extra="forbid")

    excerpt: str = Field(min_length=1, max_length=5000)
    span: SourceSpan


class PatientHistoryBase(BaseModel):
    model_config = ConfigDict(extra="forbid")

    chief_concerns: list[HistoryEntry] = Field(default_factory=list, max_length=20)
    onset: list[HistoryEntry] = Field(default_factory=list, max_length=20)
    existing_conditions: list[HistoryEntry] = Field(default_factory=list, max_length=20)
    medications: list[HistoryEntry] = Field(default_factory=list, max_length=20)
    allergies: list[HistoryEntry] = Field(default_factory=list, max_length=20)
    previous_treatments: list[HistoryEntry] = Field(default_factory=list, max_length=20)
    relevant_events: list[HistoryEntry] = Field(default_factory=list, max_length=20)
    missing_information: list[str] = Field(default_factory=list, max_length=20)
    clarification_questions: list[str] = Field(default_factory=list, max_length=20)
    source_excerpt: str | None = Field(default=None, min_length=1, max_length=5000)
    source_span: SourceSpan | None = None
    temporal_precision: Literal["unknown", "approximate"] | None = None

    @model_validator(mode="after")
    def require_complete_reference(self):
        if (self.source_excerpt is None) != (self.source_span is None):
            raise ValueError("Provide both an excerpt and its source span")
        return self


class PatientHistoryResponse(PatientHistoryBase):
    model_config = ConfigDict(from_attributes=True)

    id: int
    statement_id: int
    reconstruction_id: int | None
    version: int
    created_at: datetime
    updated_at: datetime


HISTORY_FIELDS = tuple(PatientHistoryBase.model_fields)
