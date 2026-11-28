from io import BytesIO
import os
from zipfile import BadZipFile, ZipFile
import re
import uuid
from pathlib import Path
from fastapi import HTTPException, UploadFile, status
from app.core.config import settings
from app.services.binary_storage import FILE_LIMIT, check_file_size

ALLOWED_EXTENSIONS = {
    "pdf": "pdf",
    "docx": "docx",
    "txt": "txt",
    "csv": "txt",
    "log": "txt",
    "png": "image",
    "jpg": "image",
    "jpeg": "image",
    "webp": "image",
    "mp3": "audio",
    "wav": "audio",
    "m4a": "audio",
    "ogg": "audio"
}


def is_storage_mount(root: Path) -> bool:
    if root.is_mount():
        return True
    mount_table = Path("/proc/self/mountinfo")
    if not mount_table.is_file():
        return False
    # Linux bind mounts can share a device with their parent.
    target = str(root.resolve()).replace("\\", r"\134").replace(" ", r"\040").replace("\t", r"\011").replace("\n", r"\012")
    return any(line.split()[4] == target for line in mount_table.read_text().splitlines())


def initialize_storage() -> None:
    if settings.STORAGE_BACKEND != "persistent_disk":
        return
    root = settings.STORAGE_ROOT
    if not root.is_dir() or root.is_symlink() or not is_storage_mount(root):
        raise RuntimeError("Private storage mount is unavailable.")
    for directory in (Path(settings.UPLOAD_DIR), Path(settings.REPORTS_DIR)):
        directory.mkdir(mode=0o700, exist_ok=True)
        if directory.is_symlink() or not directory.is_dir() or not os.access(directory, os.W_OK):
            raise RuntimeError("Private storage directory is unavailable.")


def sanitize_filename(filename: str) -> str:
    """Removes unsafe characters from filenames to avoid path traversal."""
    filename = filename.replace("\\", "/").rsplit("/", 1)[-1]
    filename = re.sub(r'[^a-zA-Z0-9_.-]', '_', filename)
    return filename[-180:]


def validate_file_size(file_size_bytes: int) -> None:
    """Validates that uploaded file does not exceed maximum configured size."""
    if settings.STORAGE_BACKEND == "database":
        check_file_size(file_size_bytes)
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    if file_size_bytes > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds maximum size limit of {settings.MAX_UPLOAD_SIZE_MB}MB."
        )


def stored_file(path: str, directory: str | Path) -> Path:
    """Resolve a database file reference within its expected storage directory."""
    target = Path(path).resolve()
    root = Path(directory).resolve()
    if not target.is_relative_to(root) or not target.is_file():
        raise HTTPException(404, "File is unavailable.")
    return target


def validate_file_content(content: bytes, extension: str) -> None:
    if extension == "pdf":
        valid = content.startswith(b"%PDF-")
    elif extension == "docx":
        try:
            with ZipFile(BytesIO(content)) as document:
                entries = document.infolist()
                names = {item.filename for item in entries}
                valid = (
                    {"[Content_Types].xml", "word/document.xml"} <= names
                    and len(entries) <= 2000
                    and sum(item.file_size for item in entries) <= upload_limit() * 4
                )
        except BadZipFile:
            valid = False
    elif extension in ("txt", "csv", "log"):
        valid = bool(content) and b"\x00" not in content
    else:
        valid = {
            "png": content.startswith(b"\x89PNG\r\n\x1a\n"),
            "jpg": content.startswith(b"\xff\xd8\xff"),
            "jpeg": content.startswith(b"\xff\xd8\xff"),
            "webp": content.startswith(b"RIFF") and content[8:12] == b"WEBP",
            "wav": content.startswith(b"RIFF") and content[8:12] == b"WAVE",
            "mp3": content.startswith(b"ID3") or (len(content) > 1 and content[0] == 0xFF and content[1] & 0xE0 == 0xE0),
            "m4a": content[4:8] == b"ftyp",
            "ogg": content.startswith(b"OggS"),
        }[extension]
    if not valid:
        raise HTTPException(415, "The file contents do not match a supported format.")


def upload_limit() -> int:
    configured = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    return min(configured, FILE_LIMIT) if settings.STORAGE_BACKEND == "database" else configured


def read_upload_file(file: UploadFile) -> tuple[str, str, bytes]:
    original_filename = sanitize_filename(file.filename or "uploaded_file")
    ext = original_filename.rsplit(".", 1)[-1].lower() if "." in original_filename else ""
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File type '{ext}' is not supported. Allowed extensions: {list(ALLOWED_EXTENSIONS.keys())}"
        )
    
    content = file.file.read(upload_limit() + 1)
    validate_file_size(len(content))
    validate_file_content(content, ext)
    return original_filename, ext, content


def save_upload_file(file: UploadFile, case_id: int) -> tuple[str, str, str, int]:
    original_filename, ext, content = read_upload_file(file)
    root = Path(settings.UPLOAD_DIR).resolve()
    case_folder = (root / f"case_{case_id}").resolve()
    if case_folder != root / f"case_{case_id}":
        raise HTTPException(503, "Case storage is unavailable.")
    case_folder.mkdir(parents=True, exist_ok=True)
    
    unique_prefix = uuid.uuid4().hex
    stored_filename = f"{unique_prefix}_{original_filename}"
    target_path = os.path.join(case_folder, stored_filename)
    
    with open(target_path, "xb") as f:
        f.write(content)
        
    return target_path, original_filename, ext, len(content)
