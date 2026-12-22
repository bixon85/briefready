"""Server-side secret encryption for user-provided provider credentials.

The encryption key lives outside the database (environment variable or a
local key file with restrictive permissions).  Plaintext keys are never
returned to the client or written to logs.
"""

from __future__ import annotations

import base64
import hashlib
import os
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken

from app.config import get_settings


def _key_path() -> Path:
    settings = get_settings()
    path = Path(settings.secret_key_file)
    if not path.is_absolute():
        # backend/app/services/secret_store.py -> backend/
        path = Path(__file__).resolve().parents[2] / path
    return path


def _normalise_key(raw: str) -> bytes:
    raw = raw.strip()
    try:
        Fernet(raw.encode("utf-8"))
        return raw.encode("utf-8")
    except Exception:
        digest = hashlib.sha256(raw.encode("utf-8")).digest()
        return base64.urlsafe_b64encode(digest)


def get_fernet() -> Fernet:
    env_key = os.getenv("BRIEFREADY_SECRET_KEY", "").strip()
    if env_key:
        return Fernet(_normalise_key(env_key))
    path = _key_path()
    if path.exists():
        raw = path.read_text(encoding="utf-8").strip()
        if raw:
            return Fernet(_normalise_key(raw))
    path.parent.mkdir(parents=True, exist_ok=True)
    key = Fernet.generate_key()
    path.write_bytes(key)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return Fernet(key)


def encrypt_secret(value: str) -> str:
    if not value:
        return ""
    return get_fernet().encrypt(value.encode("utf-8")).decode("utf-8")


def decrypt_secret(token: str) -> str:
    if not token:
        return ""
    try:
        return get_fernet().decrypt(token.encode("utf-8")).decode("utf-8")
    except (InvalidToken, ValueError):
        return ""


def mask_secret(value: str) -> str:
    if not value:
        return ""
    return f"••••{value[-4:]}" if len(value) >= 4 else "••••"
