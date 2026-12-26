"""Improvement 3: multi-tenant access control helpers.

Rules
-----
* Single-user local mode (``AUTH_REQUIRED=false``, the default): requests
  without an ``Authorization`` header behave exactly like the original MVP so
  existing workflows keep working.
* Collaborative mode (``AUTH_REQUIRED=true``): every protected ``/api`` route
  requires a valid Bearer session token (401 otherwise).
* Whenever a valid session token is present, workspace membership is enforced
  for every workspace-scoped request/project, regardless of mode.
* Unassigned (workspace_id IS NULL) legacy records remain accessible as shared
  legacy data; they can be attached to a workspace through the explicit
  ``POST /api/workspaces/{workspace_id}/projects/{project_id}`` endpoint.

Roles
-----
owner / admin / editor / reviewer / viewer
  read  : any member
  write : owner, admin, editor
  review: owner, admin, reviewer
  admin : owner, admin
"""

from __future__ import annotations

import re
from typing import Any

from fastapi import Depends, Header, HTTPException, Request
from sqlalchemy.orm import Session

from app.database import get_db

from app import models
from app.config import get_settings
from app.services.auth import get_user_from_session, get_user_role_in_workspace

READ_ROLES = {"owner", "admin", "editor", "reviewer", "viewer"}
WRITE_ROLES = {"owner", "admin", "editor"}
REVIEW_ROLES = {"owner", "admin", "reviewer"}
ADMIN_ROLES = {"owner", "admin"}

_RESOURCE_RE = re.compile(r"^/api/(projects|requests)/([^/]+)(?:/.*)?$")
_PROPOSED_CHANGE_RE = re.compile(r"^/api/(proposed-changes|scope-changes)/([^/]+)(?:/.*)?$")
_APPROVAL_SUFFIXES = (
    "/approve", "/approve-plan", "/review", "/accept",
)


def auth_required() -> bool:
    return bool(get_settings().auth_required)


def resolve_user(db: Session, authorization: str | None) -> models.User | None:
    """Resolve a Bearer token to a user, or None when absent/invalid."""
    if not authorization or not authorization.startswith("Bearer "):
        return None
    token = authorization[len("Bearer "):].strip()
    if not token:
        return None
    return get_user_from_session(db, token)


def _deny_anonymous() -> None:
    if auth_required():
        raise HTTPException(status_code=401, detail="Authentication required")


def check_workspace_access(
    db: Session, user: models.User | None, workspace_id: str, roles: set[str] | None = None
) -> str | None:
    """Raise 401/403 unless *user* may access *workspace_id* with one of *roles*."""
    if user is None:
        _deny_anonymous()
        return None
    role = get_user_role_in_workspace(db, user, workspace_id)
    if role is None:
        raise HTTPException(status_code=403, detail="You do not have access to this workspace")
    if roles is not None and role not in roles:
        raise HTTPException(status_code=403, detail="Insufficient workspace permissions for this action")
    return role


def check_request_access(
    db: Session, user: models.User | None, request_id: str, roles: set[str] | None = None
) -> models.Request:
    """Validate access to a request record referenced by its ID in the URL."""
    record = db.query(models.Request).filter(models.Request.id == request_id).first()
    if record is None:
        raise HTTPException(status_code=404, detail="Request not found")
    if user is None:
        _deny_anonymous()
        return record
    workspace_id = getattr(record, "workspace_id", None)
    if workspace_id:
        check_workspace_access(db, user, workspace_id, roles)
    return record


def check_project_access(
    db: Session, user: models.User | None, project_id: str, roles: set[str] | None = None
) -> models.Project:
    """Validate access to a project record referenced by its ID in the URL.

    Project IDs are equal to their request ID (1:1) or may be a request ID
    directly (``ensure_project`` accepts both), so both are checked.
    """
    project = db.query(models.Project).filter(models.Project.id == project_id).first()
    if project is None:
        # The Studio resolves a project lazily from a request id.
        request = (
            db.query(models.Request)
            .filter((models.Request.id == project_id))
            .first()
        )
        if request is None:
            raise HTTPException(status_code=404, detail="Project not found")
        if user is None:
            _deny_anonymous()
            return project  # type: ignore[return-value]
        workspace_id = getattr(request, "workspace_id", None)
        if workspace_id:
            check_workspace_access(db, user, workspace_id, roles)
        return project  # type: ignore[return-value]
    if user is None:
        _deny_anonymous()
        return project
    workspace_id = getattr(project, "workspace_id", None)
    if workspace_id:
        check_workspace_access(db, user, workspace_id, roles)
    return project


def roles_for_request(method: str, path: str) -> set[str]:
    """Pick required roles from the HTTP method and route shape."""
    upper = method.upper()
    if upper in {"GET", "HEAD", "OPTIONS"}:
        return READ_ROLES
    if path.startswith("/api/deployments") or path.endswith(("/approve", "/approve-plan", "/review")):
        return REVIEW_ROLES
    if "/builds/" in path and upper == "POST" and path.rstrip("/").endswith(("/start", "/retry", "/cancel", "/export", "/export/download", "/chat")):
        return WRITE_ROLES
    if "/invitations" in path or "/members" in path:
        return ADMIN_ROLES
    return WRITE_ROLES


def enforce_url_access(db: Session, method: str, path: str, authorization: str | None) -> None:
    """Central guard called by the tenant-isolation middleware.

    Raises HTTPException when an authenticated user touches a workspace
    resource they do not belong to (or any protected route when auth is
    required and no valid session exists).
    """
    # Auth endpoints are always public.
    if path.startswith("/api/auth/") or path in {"/api/health", "/api/config", "/health"}:
        return
    # Workspace collection endpoints are handled inside their route handlers.
    match = _RESOURCE_RE.match(path)
    change_match = _PROPOSED_CHANGE_RE.match(path)
    if not match and not change_match:
        # In collaborative mode every other /api route still needs a session.
        if auth_required():
            user = resolve_user(db, authorization)
            if user is None:
                raise HTTPException(status_code=401, detail="Authentication required")
        return

    user = resolve_user(db, authorization)
    if user is None:
        _deny_anonymous()
        return

    roles = roles_for_request(method, path)
    if match:
        kind, resource_id = match.group(1), match.group(2)
        if kind == "projects":
            check_project_access(db, user, resource_id, roles)
        else:
            check_request_access(db, user, resource_id, roles)
    elif change_match:
        kind, change_id = change_match.group(1), change_match.group(2)
        model = models.ProposedChange if kind == "proposed-changes" else models.ScopeChange
        row = db.query(model).filter(model.id == change_id).first()
        if row is None:
            raise HTTPException(status_code=404, detail="Change not found")
        check_request_access(db, user, row.request_id, roles)


def tenant_guard(
    request: Request,
    db: Session = Depends(get_db),
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> None:
    """Router-level dependency: enforces tenant isolation on every API call."""
    enforce_url_access(db, request.method, request.url.path, authorization)
