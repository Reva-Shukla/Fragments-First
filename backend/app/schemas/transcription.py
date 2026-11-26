from typing import List, Optional
from pydantic import BaseModel, Field


class TranscriptionStatusResponse(BaseModel):
    available: bool
    provider: str
    model: Optional[str] = None
    max_duration_seconds: int
    max_file_size_mb: int
    supported_mime_types: List[str] = Field(default_factory=list)
    message: str


class TranscriptionResponse(BaseModel):
    transcript: str
    provider: str
    duration_seconds: Optional[float] = None
    requires_user_review: bool = True
