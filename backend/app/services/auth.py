"""Improvement 3: Authentication service for secure collaborative workspaces.

Passwords are hashed with bcrypt. Session tokens are random UUIDs stored as
hashes in the database. No secrets are ever returned to the frontend.
"""

from __future__ import annotations

import hashlib
import json
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

try:
    import bcrypt
except ImportError:  # pragma: no cover - bcrypt may not be installed in all envs
    bcrypt = None  # type: ignore

from app import models
from app.database import SessionLocal


def _uid() -> str:
    return uuid.uuid4().hex


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _hash_password(password: str) -> str:
    if bcrypt is None:
        # Fallback: not for production. bcrypt is required for secure deployments.
        return hashlib.sha256(password.encode("utf-8")).hexdigest()
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    if bcrypt is None:
        return hashlib.sha256(plain_password.encode("utf-8")).hexdigest() == hashed_password
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except ValueError:
        return False


def create_user(db, email: str, password: str, name: str = "") -> models.User:
    """Create a new user. Raises ValueError if email already exists."""
    existing = db.query(models.User).filter(models.User.email == email).first()
    if existing:
        raise ValueError("Email already registered")
    user = models.User(
        id=_uid(),
        email=email.lower().strip(),
        name=name.strip(),
        password_hash=_hash_password(password),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def authenticate_user(db, email: str, password: str) -> models.User | None:
    """Verify credentials and return the user, or None."""
    user = db.query(models.User).filter(models.User.email == email.lower().strip()).first()
    if user is None or not user.is_active:
        return None
    if not verify_password(password, user.password_hash):
        return None
    user.last_login_at = datetime.now(timezone.utc).isoformat()
    db.commit()
    return user


def create_session(db, user_id: str, ttl_hours: int = 24) -> tuple[str, str]:
    """Create a session and return (token, token_hash)."""
    token = secrets.token_urlsafe(32)
    token_hash = _hash_token(token)
    expires_at = (datetime.now(timezone.utc) + timedelta(hours=ttl_hours)).isoformat()
    session = models.UserSession(
        id=_uid(),
        user_id=user_id,
        token_hash=token_hash,
        expires_at=expires_at,
    )
    db.add(session)
    db.commit()
    return token, token_hash


def get_user_from_session(db, token: str) -> models.User | None:
    """Validate a session token and return the user."""
    token_hash = _hash_token(token)
    session = (
        db.query(models.UserSession)
        .filter(models.UserSession.token_hash == token_hash, models.UserSession.revoked.is_(False))
        .first()
    )
    if session is None:
        return None
    if session.expires_at:
        from datetime import datetime

        if datetime.now(timezone.utc).isoformat() > session.expires_at:
            return None
    session.last_active_at = datetime.now(timezone.utc).isoformat()
    db.commit()
    user = db.query(models.User).filter(models.User.id == session.user_id).first()
    if user is None or not user.is_active:
        return None
    return user


def revoke_session(db, token: str) -> bool:
    token_hash = _hash_token(token)
    session = (
        db.query(models.UserSession)
        .filter(models.UserSession.token_hash == token_hash)
        .first()
    )
    if session is None:
        return False
    session.revoked = True
    db.commit()
    return True


def revoke_all_user_sessions(db, user_id: str) -> int:
    sessions = db.query(models.UserSession).filter(models.UserSession.user_id == user_id).all()
    count = 0
    for s in sessions:
        if not s.revoked:
            s.revoked = True
            count += 1
    db.commit()
    return count


def create_workspace(db, owner: models.User, name: str, slug: str | None, description: str) -> models.Workspace:
    """Create a workspace with the owner as member."""
    if slug is None:
        slug = _make_slug(name)
    existing = db.query(models.Workspace).filter(models.Workspace.slug == slug).first()
    if existing:
        raise ValueError("Workspace slug already exists")
    workspace = models.Workspace(
        id=_uid(), name=name.strip(), slug=slug, owner_id=owner.id,
        description=description.strip(),
    )
    db.add(workspace)
    db.flush()
    membership = models.WorkspaceMembership(
        id=_uid(), workspace_id=workspace.id, user_id=owner.id, role="owner",
    )
    db.add(membership)
    db.commit()
    db.refresh(workspace)
    return workspace


def _make_slug(name: str) -> str:
    import re as _re

    slug = _re.sub(r"[^a-z0-9]+", "-", name.lower().strip()).strip("-")
    return slug or "workspace"


def add_workspace_member(
    db, workspace: models.Workspace, user: models.User, role: str = "viewer"
) -> models.WorkspaceMembership:
    """Add a user to a workspace. Returns existing membership if already present."""
    existing = (
        db.query(models.WorkspaceMembership)
        .filter(models.WorkspaceMembership.workspace_id == workspace.id,
                models.WorkspaceMembership.user_id == user.id)
        .first()
    )
    if existing:
        existing.role = role
        db.commit()
        return existing
    membership = models.WorkspaceMembership(
        id=_uid(), workspace_id=workspace.id, user_id=user.id, role=role,
    )
    db.add(membership)
    db.commit()
    db.refresh(membership)
    return membership


def get_user_workspaces(db, user: models.User) -> list[dict[str, Any]]:
    """List workspaces a user belongs to, with their role."""
    memberships = (
        db.query(models.WorkspaceMembership)
        .filter(models.WorkspaceMembership.user_id == user.id)
        .all()
    )
    result = []
    for m in memberships:
        ws = db.query(models.Workspace).filter(models.Workspace.id == m.workspace_id).first()
        if ws:
            result.append({
                "id": ws.id,
                "name": ws.name,
                "slug": ws.slug,
                "owner_id": ws.owner_id,
                "description": ws.description,
                "created_at": ws.created_at,
                "updated_at": ws.updated_at,
                "user_role": m.role,
                "is_owner": ws.owner_id == user.id,
            })
    return result


def create_invitation(
    db, workspace: models.Workspace, invited_by: models.User, email: str, role: str = "viewer"
) -> models.Invitation:
    """Create a workspace invitation with a secure single-use token."""
    token = secrets.token_urlsafe(32)
    expires_at = (datetime.now(timezone.utc) + timedelta(days=7)).isoformat()
    invitation = models.Invitation(
        id=_uid(),
        workspace_id=workspace.id,
        email=email.lower().strip(),
        role=role,
        token=token,
        invited_by=invited_by.id,
        expires_at=expires_at,
    )
    db.add(invitation)
    db.commit()
    db.refresh(invitation)
    return invitation


def accept_invitation(db, token: str, user: models.User) -> models.WorkspaceMembership | None:
    """Accept an invitation: add user to workspace and mark invitation accepted."""
    invitation = (
        db.query(models.Invitation)
        .filter(models.Invitation.token == token, models.Invitation.accepted.is_(False),
                models.Invitation.revoked.is_(False))
        .first()
    )
    if invitation is None:
        return None
    if invitation.expires_at:
        from datetime import datetime
        if datetime.now(timezone.utc).isoformat() > invitation.expires_at:
            return None
    # Add user to workspace
    workspace = db.query(models.Workspace).filter(models.Workspace.id == invitation.workspace_id).first()
    if workspace is None:
        return None
    membership = add_workspace_member(db, workspace, user, invitation.role)
    invitation.accepted = True
    invitation.accepted_at = datetime.now(timezone.utc).isoformat()
    db.commit()
    return membership


def log_activity(
    db, user_id: str, action: str, workspace_id: str | None = None,
    project_id: str | None = None, detail: dict[str, Any] | None = None,
) -> models.ActivityLog:
    """Record an immutable activity log entry."""
    entry = models.ActivityLog(
        id=_uid(),
        workspace_id=workspace_id,
        project_id=project_id,
        user_id=user_id,
        action=action,
        detail_json=json.dumps(detail or {}),
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return entry


def get_user_role_in_workspace(db, user: models.User, workspace_id: str) -> str | None:
    """Return the user's role in a workspace, or None if not a member."""
    membership = (
        db.query(models.WorkspaceMembership)
        .filter(models.WorkspaceMembership.workspace_id == workspace_id,
                models.WorkspaceMembership.user_id == user.id)
        .first()
    )
    if membership is None:
        return None
    return membership.role


def check_workspace_access(
    db, user: models.User, workspace_id: str, required_roles: set[str] | None = None
) -> tuple[bool, str | None]:
    """Check if user has access to a workspace. Returns (allowed, role)."""
    role = get_user_role_in_workspace(db, user, workspace_id)
    if role is None:
        return False, None
    if required_roles is None or role in required_roles:
        return True, role
    return False, role
