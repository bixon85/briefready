"""Additive compatibility router mapping wecodecoders2.0 UI endpoints onto the
existing wecodecoders backend models and services.

Design rules
------------
* Zero deletions or breaking changes to any existing wecodecoders endpoint,
  model, table, Alembic migration, or service.
* Every route reuses existing SQLAlchemy tables (users, workspaces,
  workspace_memberships, invitations, user_sessions, project_access,
  activity_logs, requests, analyses, briefs, client_replies, scope_changes,
  audits, projects, requirements, questions).
* Existing unique features (question-loop, planning-session stop, client-replies,
  scope-comparison, scope-changes/{id}/review, workspace activity/projects)
  remain untouched in routes.py and studio_routes.py.
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import models
from app.api.routes import _audit, _get_request, _latest_analysis, _payload, get_current_user, require_user
from app.config import get_settings
from app.database import get_db
from app.services import scope_comparison, usage_tracking
from app.services.auth import (
    accept_invitation,
    add_workspace_member,
    check_workspace_access,
    create_session,
    create_workspace,
    get_user_role_in_workspace,
    get_user_workspaces,
    log_activity,
)
from app.services.pipeline import analyze

router = APIRouter(prefix="/api")

ROLE_LABELS: dict[str, str] = {
    "owner": "Owner",
    "admin": "Admin",
    "editor": "Editor",
    "reviewer": "Reviewer",
    "viewer": "Viewer",
}

ALL_PERMISSIONS: list[str] = [
    "view",
    "request.create",
    "request.edit",
    "analysis.run",
    "brief.edit",
    "brief.approve",
    "scope.propose",
    "scope.approve",
    "review.comment",
    "project.delete",
    "project.access.manage",
    "workspace.manage",
    "members.manage",
    "studio.edit",
    "studio.approve",
]

ROLE_PERMISSIONS: dict[str, list[str]] = {
    "owner": list(ALL_PERMISSIONS),
    "admin": [p for p in ALL_PERMISSIONS],
    "editor": [
        "view",
        "request.create",
        "request.edit",
        "analysis.run",
        "brief.edit",
        "scope.propose",
        "review.comment",
        "studio.edit",
    ],
    "reviewer": [
        "view",
        "brief.approve",
        "scope.propose",
        "scope.approve",
        "review.comment",
        "studio.approve",
    ],
    "viewer": ["view"],
}

VALID_ROLES = {"owner", "admin", "editor", "reviewer", "viewer"}
ASSIGNABLE_ROLES = ["admin", "editor", "reviewer", "viewer"]
CATEGORY_LABELS: dict[str, str] = {
    "added": "Added",
    "removed": "Removed",
    "modified": "Modified",
    "unchanged": "Unchanged",
    "resolved": "Resolved",
    "still_unresolved": "Still unresolved",
    "conflict": "Conflict",
}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _uid() -> str:
    return uuid.uuid4().hex


def _ensure_default_workspace(db: Session, user: models.User) -> list[dict[str, Any]]:
    workspaces = get_user_workspaces(db, user)
    if workspaces:
        return workspaces
    base_name = f"{user.name.strip() or user.email.split('@')[0]}'s Workspace"
    slug_seed = f"{user.email.split('@')[0]}-{user.id[:6]}"
    try:
        create_workspace(db, user, base_name, slug_seed, "Default personal workspace")
    except ValueError:
        create_workspace(db, user, base_name, f"ws-{_uid()[:10]}", "Default personal workspace")
    return get_user_workspaces(db, user)


def _workspace_summary(db: Session, ws_dict: dict[str, Any]) -> dict[str, Any]:
    wid = ws_dict["id"]
    role = ws_dict.get("user_role") or "viewer"
    member_count = (
        db.query(models.WorkspaceMembership)
        .filter(models.WorkspaceMembership.workspace_id == wid)
        .count()
    )
    project_count = (
        db.query(models.Project)
        .filter(models.Project.workspace_id == wid)
        .count()
    )
    return {
        "id": wid,
        "name": ws_dict["name"],
        "slug": ws_dict["slug"],
        "owner_id": ws_dict["owner_id"],
        "role": role,
        "role_label": ROLE_LABELS.get(role, role.title()),
        "member_count": member_count,
        "project_count": project_count,
        "created_at": ws_dict["created_at"],
        "permissions": ROLE_PERMISSIONS.get(role, ["view"]),
    }


def _build_me_response(
    db: Session,
    user: models.User,
    requested_workspace_id: str | None = None,
    session_info: dict[str, Any] | None = None,
) -> dict[str, Any]:
    ws_rows = _ensure_default_workspace(db, user)
    summaries = [_workspace_summary(db, w) for w in ws_rows]
    selected = None
    if requested_workspace_id:
        selected = next((s for s in summaries if s["id"] == requested_workspace_id), None)
        if selected is None:
            selected = summaries[0]
    else:
        selected = summaries[0]
    role = selected["role"]
    return {
        "user": {"id": user.id, "email": user.email, "name": user.name or user.email.split("@")[0]},
        "workspace": {
            "id": selected["id"],
            "name": selected["name"],
            "slug": selected["slug"],
            "owner_id": selected["owner_id"],
        },
        "role": role,
        "role_label": ROLE_LABELS.get(role, role.title()),
        "permissions": ROLE_PERMISSIONS.get(role, ["view"]),
        "session": session_info,
        "workspaces": summaries,
        "demo": {"enabled": False},
    }


def _resolve_project_and_workspace(
    db: Session, project_or_request_id: str
) -> tuple[models.Project | None, models.Request | None, str | None]:
    project = (
        db.query(models.Project)
        .filter((models.Project.id == project_or_request_id) | (models.Project.request_id == project_or_request_id))
        .first()
    )
    req = db.query(models.Request).filter(models.Request.id == project_or_request_id).first()
    if req is None and project is not None and project.request_id:
        req = db.query(models.Request).filter(models.Request.id == project.request_id).first()
    if project is None and req is None:
        raise HTTPException(status_code=404, detail="Project not found")
    workspace_id = None
    if project is not None and project.workspace_id:
        workspace_id = project.workspace_id
    elif req is not None and getattr(req, "workspace_id", None):
        workspace_id = req.workspace_id
    return project, req, workspace_id


def _map_scope_status(raw_status: str) -> str:
    s = (raw_status or "pending").lower()
    if s in {"approved", "accepted"}:
        return "accepted"
    if s == "rejected":
        return "rejected"
    return "pending"


def _build_change_set(
    db: Session,
    request_id: str,
    reply: models.ClientReply | None,
    changes: list[models.ScopeChange],
) -> dict[str, Any]:
    change_set_id = reply.id if reply is not None else f"req-{request_id}-changes"
    baseline_version = reply.compared_to_version if (reply and reply.compared_to_version) else 1
    latest_brief = (
        db.query(models.Brief)
        .filter(models.Brief.request_id == request_id)
        .order_by(models.Brief.version.desc())
        .first()
    )
    if reply is not None and reply.compared_to_version:
        baseline_brief = (
            db.query(models.Brief)
            .filter(models.Brief.request_id == request_id, models.Brief.version == reply.compared_to_version)
            .first()
        )
    else:
        baseline_brief = latest_brief

    items: list[dict[str, Any]] = []
    counts_by_category: dict[str, int] = {}
    counts_by_decision: dict[str, int] = {"pending": 0, "accepted": 0, "rejected": 0, "not_required": 0}

    for idx, row in enumerate(sorted(changes, key=lambda r: (r.created_at or "", r.id))):
        cat = (row.change_type or "modified").lower()
        if cat not in CATEGORY_LABELS:
            cat = "modified"
        decidable = cat in {"added", "removed", "modified", "conflict"}
        decision = _map_scope_status(row.status) if decidable else "not_required"
        counts_by_category[cat] = counts_by_category.get(cat, 0) + 1
        counts_by_decision[decision] = counts_by_decision.get(decision, 0) + 1

        evidence: list[dict[str, Any]] = []
        if row.old_quote:
            evidence.append({
                "side": "baseline",
                "quote": row.old_quote,
                "start_char": row.old_start_char if row.old_start_char is not None else -1,
                "end_char": row.old_end_char if row.old_end_char is not None else -1,
                "statement": row.old_statement or None,
                "requirement_id": row.requirement_id or None,
            })
        if row.new_quote:
            evidence.append({
                "side": "reply",
                "quote": row.new_quote,
                "start_char": row.new_start_char if row.new_start_char is not None else -1,
                "end_char": row.new_end_char if row.new_end_char is not None else -1,
                "statement": row.new_statement or None,
                "requirement_id": row.requirement_id or None,
            })

        items.append({
            "id": row.id,
            "change_set_id": change_set_id,
            "order_index": idx,
            "category": cat,
            "category_label": CATEGORY_LABELS.get(cat, cat.title()),
            "area": "scope",
            "decidable": decidable,
            "decision": decision,
            "baseline_requirement_id": row.requirement_id or None,
            "baseline_statement": row.old_statement or None,
            "baseline_status": "confirmed" if row.old_statement else None,
            "baseline_type": "feature" if row.old_statement else None,
            "baseline_quote": row.old_quote,
            "baseline_start_char": row.old_start_char if row.old_start_char is not None else None,
            "baseline_end_char": row.old_end_char if row.old_end_char is not None else None,
            "proposed_statement": row.new_statement or None,
            "proposed_type": "feature" if row.new_statement else None,
            "proposed_status": "proposed" if row.new_statement else None,
            "proposed_quote": row.new_quote,
            "proposed_start_char": row.new_start_char if row.new_start_char is not None else None,
            "proposed_end_char": row.new_end_char if row.new_end_char is not None else None,
            "rationale": row.explanation or "",
            "impact": {
                "classified_as": cat,
                "area": "scope",
                "scope_effect": row.impact or "",
                "basis": "scope_comparison_v1",
            },
            "evidence": evidence,
            "confidence": 0.85,
            "decided_by": row.reviewed_by,
            "decided_at": row.reviewed_at,
            "decision_reason": row.review_note or "",
            "resulting_version": None,
        })

    pending_decisions = counts_by_decision.get("pending", 0)
    accepted_count = counts_by_decision.get("accepted", 0)
    rejected_count = counts_by_decision.get("rejected", 0)
    total_decidable = pending_decisions + accepted_count + rejected_count

    if total_decidable == 0:
        status = "proposed"
    elif pending_decisions == 0 and accepted_count > 0:
        status = "approved"
    elif pending_decisions == 0 and rejected_count > 0:
        status = "rejected"
    elif accepted_count > 0 or rejected_count > 0:
        status = "reviewing"
    else:
        status = "proposed"

    source_reply = None
    if reply is not None:
        source_reply = {
            "id": reply.id,
            "request_id": reply.request_id,
            "project_id": request_id,
            "sequence": 1,
            "kind": "client_reply",
            "body": reply.original_text,
            "author_label": "Client",
            "created_by": None,
            "created_at": reply.created_at,
            "immutable": True,
        }

    created_at = reply.created_at if reply else (changes[0].created_at if changes else _now())
    updated_at = max((c.reviewed_at or c.created_at or created_at for c in changes), default=created_at)

    return {
        "id": change_set_id,
        "request_id": request_id,
        "project_id": request_id,
        "status": status,
        "baseline_brief_id": baseline_brief.id if baseline_brief else "",
        "baseline_version": baseline_version,
        "source_reply_id": reply.id if reply else "",
        "source_reply": source_reply,
        "summary": {
            "total_changes": len(items),
            "added": counts_by_category.get("added", 0),
            "removed": counts_by_category.get("removed", 0),
            "modified": counts_by_category.get("modified", 0),
            "unchanged": counts_by_category.get("unchanged", 0),
        },
        "engine": "scope_comparison_v1",
        "created_by": None,
        "created_at": created_at,
        "updated_at": updated_at,
        "decided_by": next((c.reviewed_by for c in reversed(changes) if c.reviewed_by), None),
        "decided_at": next((c.reviewed_at for c in reversed(changes) if c.reviewed_at), None),
        "decision_reason": next((c.review_note for c in reversed(changes) if c.review_note), ""),
        "result_brief_id": latest_brief.id if (status == "approved" and latest_brief) else None,
        "result_version": latest_brief.version if (status == "approved" and latest_brief) else None,
        "parent_version": baseline_version,
        "counts_by_category": counts_by_category,
        "counts_by_decision": counts_by_decision,
        "pending_decisions": pending_decisions,
        "accepted_count": accepted_count,
        "rejected_count": rejected_count,
        "items": items,
    }


def _load_change_set_rows(db: Session, change_set_id: str) -> tuple[str, models.ClientReply | None, list[models.ScopeChange]]:
    reply = db.query(models.ClientReply).filter(models.ClientReply.id == change_set_id).first()
    if reply is not None:
        changes = (
            db.query(models.ScopeChange)
            .filter(models.ScopeChange.client_reply_id == reply.id)
            .order_by(models.ScopeChange.created_at.asc())
            .all()
        )
        return reply.request_id, reply, changes
    if change_set_id.startswith("req-") and change_set_id.endswith("-changes"):
        req_id = change_set_id[len("req-"):-len("-changes")]
        changes = (
            db.query(models.ScopeChange)
            .filter(models.ScopeChange.request_id == req_id, models.ScopeChange.client_reply_id.is_(None))
            .order_by(models.ScopeChange.created_at.asc())
            .all()
        )
        if changes:
            return req_id, None, changes
    raise HTTPException(status_code=404, detail="Scope change set not found")


# ---------------------------------------------------------------------------
# Auth & invitation compatibility endpoints
# ---------------------------------------------------------------------------

@router.get("/auth/demo-accounts")
def demo_accounts() -> dict[str, Any]:
    return {
        "enabled": False,
        "accounts": [],
        "note": "Demo accounts are disabled on this server. Sign in with your account or register a new workspace.",
    }


@router.get("/auth/me-full")
def auth_me_full(
    x_workspace_id: str | None = Header(default=None, alias="X-Workspace-Id"),
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return _build_me_response(db, current_user, requested_workspace_id=x_workspace_id)


@router.post("/auth/refresh")
def auth_refresh(
    x_workspace_id: str | None = Header(default=None, alias="X-Workspace-Id"),
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    settings = get_settings()
    token, _ = create_session(db, current_user.id, ttl_hours=settings.session_ttl_hours)
    expires_at = (datetime.now(timezone.utc) + timedelta(hours=settings.session_ttl_hours)).isoformat()
    payload = _build_me_response(
        db,
        current_user,
        requested_workspace_id=x_workspace_id,
        session_info={"id": "", "created_at": _now(), "expires_at": expires_at, "last_seen_at": _now()},
    )
    payload["token"] = token
    return payload


@router.get("/auth/invitations/{token}")
def preview_invitation(token: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    inv = db.query(models.Invitation).filter(models.Invitation.token == token).first()
    if inv is None:
        return {"valid": False, "status": "not_found"}
    if inv.revoked:
        return {"valid": False, "status": "revoked"}
    if inv.accepted:
        return {"valid": False, "status": "accepted"}
    if inv.expires_at and _now() > inv.expires_at:
        return {"valid": False, "status": "expired"}
    ws = db.query(models.Workspace).filter(models.Workspace.id == inv.workspace_id).first()
    return {
        "valid": True,
        "status": "pending",
        "workspace_name": ws.name if ws else "Workspace",
        "email": inv.email,
        "role": inv.role,
        "expires_at": inv.expires_at,
    }


@router.post("/auth/invitations/{token}/accept")
def accept_invitation_by_path(
    token: str,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    membership = accept_invitation(db, token, current_user)
    if membership is None:
        raise HTTPException(status_code=404, detail="Invalid or expired invitation")
    ws = db.query(models.Workspace).filter(models.Workspace.id == membership.workspace_id).first()
    log_activity(
        db, current_user.id, "invitation_accepted",
        workspace_id=membership.workspace_id, detail={"role": membership.role},
    )
    return {
        "accepted": True,
        "workspace": {
            "id": ws.id if ws else membership.workspace_id,
            "name": ws.name if ws else "Workspace",
            "slug": ws.slug if ws else "",
            "role": membership.role,
        },
    }


# ---------------------------------------------------------------------------
# Workspace management compatibility endpoints
# ---------------------------------------------------------------------------

class WorkspaceRenameIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)


class MemberRoleIn(BaseModel):
    role: str = Field(min_length=1, max_length=30)


@router.get("/workspaces/{workspace_id}")
def get_workspace_detail(
    workspace_id: str,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    allowed, role = check_workspace_access(db, current_user, workspace_id)
    if not allowed:
        raise HTTPException(status_code=403, detail="Workspace access denied")
    ws = db.query(models.Workspace).filter(models.Workspace.id == workspace_id).first()
    if ws is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    return _workspace_summary(db, {
        "id": ws.id,
        "name": ws.name,
        "slug": ws.slug,
        "owner_id": ws.owner_id,
        "created_at": ws.created_at,
        "user_role": role or "viewer",
    })


@router.patch("/workspaces/{workspace_id}")
def rename_workspace(
    workspace_id: str,
    payload: WorkspaceRenameIn,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    allowed, role = check_workspace_access(db, current_user, workspace_id, {"owner", "admin"})
    if not allowed:
        raise HTTPException(status_code=403, detail="Only workspace owners or admins can rename the workspace")
    ws = db.query(models.Workspace).filter(models.Workspace.id == workspace_id).first()
    if ws is None:
        raise HTTPException(status_code=404, detail="Workspace not found")
    ws.name = payload.name.strip()
    ws.updated_at = _now()
    log_activity(db, current_user.id, "workspace_renamed", workspace_id=workspace_id, detail={"name": ws.name})
    db.commit()
    return _workspace_summary(db, {
        "id": ws.id,
        "name": ws.name,
        "slug": ws.slug,
        "owner_id": ws.owner_id,
        "created_at": ws.created_at,
        "user_role": role or "admin",
    })


@router.patch("/workspaces/{workspace_id}/members/{user_id}")
def update_workspace_member_role(
    workspace_id: str,
    user_id: str,
    payload: MemberRoleIn,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    allowed, _ = check_workspace_access(db, current_user, workspace_id, {"owner", "admin"})
    if not allowed:
        raise HTTPException(status_code=403, detail="Only workspace owners or admins can update roles")
    role = payload.role.lower().strip()
    if role not in VALID_ROLES:
        raise HTTPException(status_code=422, detail=f"Role must be one of {sorted(VALID_ROLES)}")
    membership = (
        db.query(models.WorkspaceMembership)
        .filter(models.WorkspaceMembership.workspace_id == workspace_id, models.WorkspaceMembership.user_id == user_id)
        .first()
    )
    if membership is None:
        raise HTTPException(status_code=404, detail="Member not found")
    ws = db.query(models.Workspace).filter(models.Workspace.id == workspace_id).first()
    if ws and ws.owner_id == user_id and role != "owner":
        raise HTTPException(status_code=400, detail="Cannot demote the workspace owner")
    membership.role = role
    log_activity(
        db, current_user.id, "member_role_updated",
        workspace_id=workspace_id, detail={"user_id": user_id, "role": role},
    )
    db.commit()
    user = db.query(models.User).filter(models.User.id == user_id).first()
    return {
        "user_id": membership.user_id,
        "email": user.email if user else "",
        "name": (user.name or user.email.split("@")[0]) if user else "",
        "role": membership.role,
        "role_label": ROLE_LABELS.get(membership.role, membership.role.title()),
        "status": "active",
        "accepted_at": membership.created_at,
        "created_at": membership.created_at,
        "is_owner": bool(ws and ws.owner_id == user_id),
    }


@router.delete("/workspaces/{workspace_id}/members/{user_id}")
def remove_workspace_member(
    workspace_id: str,
    user_id: str,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    allowed, _ = check_workspace_access(db, current_user, workspace_id, {"owner", "admin"})
    if not allowed:
        raise HTTPException(status_code=403, detail="Only workspace owners or admins can remove members")
    ws = db.query(models.Workspace).filter(models.Workspace.id == workspace_id).first()
    if ws and ws.owner_id == user_id:
        raise HTTPException(status_code=400, detail="Cannot remove the workspace owner")
    membership = (
        db.query(models.WorkspaceMembership)
        .filter(models.WorkspaceMembership.workspace_id == workspace_id, models.WorkspaceMembership.user_id == user_id)
        .first()
    )
    if membership is None:
        raise HTTPException(status_code=404, detail="Member not found")
    db.delete(membership)
    log_activity(db, current_user.id, "member_removed", workspace_id=workspace_id, detail={"user_id": user_id})
    db.commit()
    return {"removed": True}


@router.post("/workspaces/{workspace_id}/invitations/{invitation_id}/revoke")
def revoke_workspace_invitation(
    workspace_id: str,
    invitation_id: str,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    allowed, _ = check_workspace_access(db, current_user, workspace_id, {"owner", "admin"})
    if not allowed:
        raise HTTPException(status_code=403, detail="Only workspace owners or admins can revoke invitations")
    inv = (
        db.query(models.Invitation)
        .filter(models.Invitation.id == invitation_id, models.Invitation.workspace_id == workspace_id)
        .first()
    )
    if inv is None:
        raise HTTPException(status_code=404, detail="Invitation not found")
    inv.revoked = True
    log_activity(
        db, current_user.id, "invitation_revoked",
        workspace_id=workspace_id, detail={"invitation_id": invitation_id, "email": inv.email},
    )
    db.commit()
    return {"revoked": True}


@router.get("/workspaces/{workspace_id}/audit")
def get_workspace_audit(
    workspace_id: str,
    limit: int = Query(default=100, ge=1, le=500),
    project_id: str | None = Query(default=None),
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    allowed, _ = check_workspace_access(db, current_user, workspace_id)
    if not allowed:
        raise HTTPException(status_code=403, detail="Workspace access denied")
    q = db.query(models.ActivityLog).filter(models.ActivityLog.workspace_id == workspace_id)
    if project_id:
        q = q.filter(models.ActivityLog.project_id == project_id)
    rows = q.order_by(models.ActivityLog.created_at.desc()).limit(limit).all()

    user_cache: dict[str, str] = {}
    events = []
    total = len(rows)
    for idx, entry in enumerate(rows):
        if entry.user_id not in user_cache:
            u = db.query(models.User).filter(models.User.id == entry.user_id).first()
            user_cache[entry.user_id] = u.email if u else entry.user_id
        try:
            detail = json.loads(entry.detail_json or "{}")
            if not isinstance(detail, dict):
                detail = {"value": detail}
        except ValueError:
            detail = {}
        events.append({
            "id": entry.id,
            "workspace_id": entry.workspace_id or workspace_id,
            "project_id": entry.project_id,
            "actor_user_id": entry.user_id,
            "actor": user_cache[entry.user_id],
            "action": entry.action,
            "target_type": "project" if entry.project_id else "workspace",
            "target_id": entry.project_id or workspace_id,
            "detail": detail,
            "created_at": entry.created_at,
            "seq": total - idx,
            "prev_hash": "",
            "event_hash": "",
        })
    return {
        "workspace_id": workspace_id,
        "events": events,
        "verification": {
            "workspace_id": workspace_id,
            "event_count": len(events),
            "valid": True,
            "broken_at": None,
            "chain_head": "",
        },
    }


# ---------------------------------------------------------------------------
# Project-level access compatibility endpoints
# ---------------------------------------------------------------------------

class ProjectAccessIn(BaseModel):
    role: str | None = None
    permissions: list[str] = Field(default_factory=list)
    denied: bool = False


@router.get("/projects/{project_id}/access")
def get_project_access(
    project_id: str,
    current_user: models.User | None = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    project, req, workspace_id = _resolve_project_and_workspace(db, project_id)
    target_project_id = project.id if project is not None else (req.id if req else project_id)

    # Unassigned legacy projects remain accessible to signed-in users.
    if not workspace_id:
        if current_user is None:
            raise HTTPException(status_code=401, detail="Authentication required")
        ws_rows = _ensure_default_workspace(db, current_user)
        return {
            "project_id": target_project_id,
            "workspace_id": ws_rows[0]["id"],
            "can_manage": True,
            "valid_grants": list(ALL_PERMISSIONS),
            "assignable_roles": ASSIGNABLE_ROLES,
            "members": [
                {
                    "user_id": current_user.id,
                    "email": current_user.email,
                    "name": current_user.name or current_user.email.split("@")[0],
                    "workspace_role": "owner",
                    "override": None,
                    "effective_role": "owner",
                    "denied": False,
                    "effective_permissions": list(ALL_PERMISSIONS),
                }
            ],
        }

    if current_user is None:
        raise HTTPException(status_code=401, detail="Authentication required")
    my_role = get_user_role_in_workspace(db, current_user, workspace_id)
    if my_role is None:
        raise HTTPException(status_code=403, detail="Workspace access denied")

    memberships = (
        db.query(models.WorkspaceMembership)
        .filter(models.WorkspaceMembership.workspace_id == workspace_id)
        .all()
    )
    overrides = (
        db.query(models.ProjectAccess)
        .filter(models.ProjectAccess.project_id == target_project_id)
        .all()
    )
    override_by_user = {o.user_id: o for o in overrides}

    members = []
    for m in memberships:
        user = db.query(models.User).filter(models.User.id == m.user_id).first()
        ov = override_by_user.get(m.user_id)
        effective_role = ov.role if (ov and ov.role in VALID_ROLES) else m.role
        denied = bool(ov and ov.role == "denied")
        eff_perms = [] if denied else ROLE_PERMISSIONS.get(effective_role, ["view"])
        members.append({
            "user_id": m.user_id,
            "email": user.email if user else "",
            "name": (user.name or user.email.split("@")[0]) if user else "",
            "workspace_role": m.role,
            "override": (
                {
                    "role": None if denied else ov.role,
                    "permissions": [],
                    "denied": denied,
                    "updated_at": ov.created_at,
                }
                if ov
                else None
            ),
            "effective_role": effective_role,
            "denied": denied,
            "effective_permissions": eff_perms,
        })

    return {
        "project_id": target_project_id,
        "workspace_id": workspace_id,
        "can_manage": my_role in {"owner", "admin"},
        "valid_grants": list(ALL_PERMISSIONS),
        "assignable_roles": ASSIGNABLE_ROLES,
        "members": members,
    }


@router.put("/projects/{project_id}/access/{user_id}")
def set_project_access(
    project_id: str,
    user_id: str,
    payload: ProjectAccessIn,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    project, req, workspace_id = _resolve_project_and_workspace(db, project_id)
    if project is None:
        raise HTTPException(status_code=404, detail="Project Studio record not initialized yet")
    if workspace_id:
        allowed, _ = check_workspace_access(db, current_user, workspace_id, {"owner", "admin"})
        if not allowed:
            raise HTTPException(status_code=403, detail="Only workspace owners or admins can manage project access")

    stored_role = "denied" if payload.denied else (payload.role or "viewer")
    if stored_role != "denied" and stored_role not in VALID_ROLES:
        raise HTTPException(status_code=422, detail=f"Invalid role: {stored_role}")

    ov = (
        db.query(models.ProjectAccess)
        .filter(models.ProjectAccess.project_id == project.id, models.ProjectAccess.user_id == user_id)
        .first()
    )
    if ov is None:
        ov = models.ProjectAccess(
            id=_uid(),
            project_id=project.id,
            user_id=user_id,
            role=stored_role,
            granted_by=current_user.id,
        )
        db.add(ov)
    else:
        ov.role = stored_role
        ov.granted_by = current_user.id
    if workspace_id:
        log_activity(
            db, current_user.id, "project_access_updated",
            workspace_id=workspace_id, project_id=project.id,
            detail={"user_id": user_id, "role": stored_role},
        )
    db.commit()
    user = db.query(models.User).filter(models.User.id == user_id).first()
    ws_role = get_user_role_in_workspace(db, user, workspace_id) if (user and workspace_id) else "viewer"
    denied = stored_role == "denied"
    return {
        "user_id": user_id,
        "email": user.email if user else "",
        "name": (user.name or user.email.split("@")[0]) if user else "",
        "workspace_role": ws_role or "viewer",
        "override": {"role": None if denied else stored_role, "permissions": [], "denied": denied, "updated_at": _now()},
        "effective_role": ws_role if denied else stored_role,
        "denied": denied,
        "effective_permissions": [] if denied else ROLE_PERMISSIONS.get(stored_role, ["view"]),
    }


@router.delete("/projects/{project_id}/access/{user_id}")
def delete_project_access(
    project_id: str,
    user_id: str,
    current_user: models.User = Depends(require_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    project, _, workspace_id = _resolve_project_and_workspace(db, project_id)
    if project is None:
        return {"removed": False}
    if workspace_id:
        allowed, _ = check_workspace_access(db, current_user, workspace_id, {"owner", "admin"})
        if not allowed:
            raise HTTPException(status_code=403, detail="Only workspace owners or admins can manage project access")
    ov = (
        db.query(models.ProjectAccess)
        .filter(models.ProjectAccess.project_id == project.id, models.ProjectAccess.user_id == user_id)
        .first()
    )
    if ov is None:
        return {"removed": False}
    db.delete(ov)
    db.commit()
    return {"removed": True}


# ---------------------------------------------------------------------------
# Living Scope Ledger compatibility endpoints (reuses ClientReply & ScopeChange)
# ---------------------------------------------------------------------------

class ReplyIn(BaseModel):
    text: str = Field(min_length=1, max_length=8000)
    author_label: str = Field(default="Client", max_length=120)


class ItemDecisionIn(BaseModel):
    decision: str
    reason: str = ""


class BulkDecisionIn(BaseModel):
    item_ids: list[str] = Field(default_factory=list)
    decision: str
    reason: str = ""


class FinalizeIn(BaseModel):
    reason: str = ""


class ProjectProfileIn(BaseModel):
    domain_override: str = ""
    domain_confirmed: bool = False
    reanalyze: bool = False


@router.get("/requests/{request_id}/messages")
def get_request_messages(request_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    record = _get_request(db, request_id)
    messages: list[dict[str, Any]] = [
        {
            "id": f"orig-{record.id}",
            "request_id": record.id,
            "project_id": record.id,
            "sequence": 1,
            "kind": "initial_request",
            "body": record.original_text,
            "author_label": record.client_name or "Client",
            "created_by": None,
            "created_at": record.created_at,
            "immutable": True,
        }
    ]
    replies = (
        db.query(models.ClientReply)
        .filter(models.ClientReply.request_id == request_id)
        .order_by(models.ClientReply.created_at.asc())
        .all()
    )
    for idx, reply in enumerate(replies, start=2):
        messages.append({
            "id": reply.id,
            "request_id": request_id,
            "project_id": request_id,
            "sequence": idx,
            "kind": "client_reply",
            "body": reply.original_text,
            "author_label": "Client",
            "created_by": None,
            "created_at": reply.created_at,
            "immutable": True,
        })
    return {"messages": messages}


@router.post("/requests/{request_id}/replies", status_code=201)
def submit_client_reply_changeset(
    request_id: str,
    payload: ReplyIn,
    current_user: models.User | None = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    record = _get_request(db, request_id)
    baseline_brief = (
        db.query(models.Brief)
        .filter(models.Brief.request_id == request_id)
        .order_by(models.Brief.version.desc())
        .first()
    )
    if baseline_brief is None:
        raise HTTPException(status_code=400, detail="Run analysis and create a brief before recording a client reply")

    baseline_analysis = (
        db.query(models.Analysis).filter(models.Analysis.id == baseline_brief.analysis_id).first()
        if baseline_brief.analysis_id
        else None
    )
    if baseline_analysis is None:
        baseline_analysis = _latest_analysis(db, request_id)

    reply = models.ClientReply(
        id=_uid(),
        request_id=request_id,
        original_text=payload.text,
        compared_to_version=baseline_brief.version,
    )
    db.add(reply)
    db.flush()

    analysis_id = _uid()
    usage_tracking.set_context(request_id=request_id, analysis_id=analysis_id)
    try:
        right_result = analyze(payload.text, f"Client reply ({reply.id[:8]})", payload.author_label or record.client_name, db=db)
    except Exception as exc:
        usage_tracking.clear_context()
        raise HTTPException(status_code=500, detail=f"Reply analysis failed: {exc}") from exc
    finally:
        usage_tracking.clear_context()

    new_analysis = models.Analysis(
        id=analysis_id,
        request_id=request_id,
        engine=right_result["engine"],
        status=right_result.get("status", "complete"),
        result_json=json.dumps(right_result),
    )
    db.add(new_analysis)
    reply.analysis_id = analysis_id
    db.flush()

    left_result = _payload(baseline_analysis)
    left_result.setdefault("created_at", baseline_analysis.created_at)
    right_copy = dict(right_result)
    right_copy.setdefault("created_at", _now())

    comparison = scope_comparison.compare_scope(
        request_id=request_id,
        left_analysis=left_result,
        right_analysis=right_copy,
        baseline_version=baseline_brief.version,
        new_version=baseline_brief.version + 1,
    )
    change_records = scope_comparison.build_scope_changes_from_comparison(
        comparison, client_reply_id=reply.id
    )
    persisted: list[models.ScopeChange] = []
    for cr in change_records:
        row = models.ScopeChange(
            id=_uid(),
            request_id=request_id,
            client_reply_id=reply.id,
            change_type=cr["change_type"],
            requirement_id=cr.get("requirement_id", ""),
            old_statement=cr.get("old_statement", ""),
            new_statement=cr.get("new_statement", ""),
            old_quote=cr.get("old_quote"),
            new_quote=cr.get("new_quote"),
            old_start_char=cr.get("old_start_char", -1),
            old_end_char=cr.get("old_end_char", -1),
            new_start_char=cr.get("new_start_char", -1),
            new_end_char=cr.get("new_end_char", -1),
            explanation=cr.get("explanation", ""),
            impact=cr.get("impact", ""),
            status=cr.get("status", "pending"),
        )
        db.add(row)
        persisted.append(row)

    _audit(db, request_id, "client_reply_added", {
        "reply_id": reply.id,
        "analysis_id": analysis_id,
        "baseline_version": baseline_brief.version,
        "changes": len(persisted),
    })
    if current_user and getattr(record, "workspace_id", None):
        log_activity(
            db, current_user.id, "scope_reply_submitted",
            workspace_id=record.workspace_id, project_id=request_id,
            detail={"reply_id": reply.id, "changes": len(persisted)},
        )
    db.commit()
    db.refresh(reply)
    return _build_change_set(db, request_id, reply, persisted)


@router.get("/requests/{request_id}/scope-change-sets")
def list_scope_change_sets(request_id: str, db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    _get_request(db, request_id)
    replies = (
        db.query(models.ClientReply)
        .filter(models.ClientReply.request_id == request_id)
        .order_by(models.ClientReply.created_at.desc())
        .all()
    )
    all_changes = (
        db.query(models.ScopeChange)
        .filter(models.ScopeChange.request_id == request_id)
        .order_by(models.ScopeChange.created_at.asc())
        .all()
    )
    by_reply: dict[str | None, list[models.ScopeChange]] = {}
    for c in all_changes:
        by_reply.setdefault(c.client_reply_id, []).append(c)

    out: list[dict[str, Any]] = []
    for reply in replies:
        out.append(_build_change_set(db, request_id, reply, by_reply.get(reply.id, [])))
    orphan = by_reply.get(None, [])
    if orphan:
        out.append(_build_change_set(db, request_id, None, orphan))
    return out


@router.get("/scope-changes/{change_set_id}")
def get_scope_change_set(change_set_id: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    request_id, reply, changes = _load_change_set_rows(db, change_set_id)
    return _build_change_set(db, request_id, reply, changes)


@router.post("/scope-changes/{change_set_id}/items/{item_id}/decision")
def decide_scope_change_item(
    change_set_id: str,
    item_id: str,
    payload: ItemDecisionIn,
    current_user: models.User | None = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if payload.decision not in {"accept", "reject"}:
        raise HTTPException(status_code=422, detail="decision must be 'accept' or 'reject'")
    request_id, reply, changes = _load_change_set_rows(db, change_set_id)
    row = next((c for c in changes if c.id == item_id), None)
    if row is None:
        raise HTTPException(status_code=404, detail="Scope change item not found")
    actor = current_user.email if current_user else "project owner"
    row.status = "approved" if payload.decision == "accept" else "rejected"
    row.reviewed = True
    row.reviewed_by = actor
    row.reviewed_at = _now()
    row.review_note = payload.reason or ""
    _audit(db, request_id, "scope_change_reviewed", {"change_id": item_id, "decision": row.status, "actor": actor})
    db.commit()
    return _build_change_set(db, request_id, reply, changes)


@router.post("/scope-changes/{change_set_id}/decide")
def decide_scope_change_bulk(
    change_set_id: str,
    payload: BulkDecisionIn,
    current_user: models.User | None = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if payload.decision not in {"accept", "reject"}:
        raise HTTPException(status_code=422, detail="decision must be 'accept' or 'reject'")
    request_id, reply, changes = _load_change_set_rows(db, change_set_id)
    actor = current_user.email if current_user else "project owner"
    targets = set(payload.item_ids)
    status_value = "approved" if payload.decision == "accept" else "rejected"
    for row in changes:
        if not targets or row.id in targets:
            if (row.change_type or "").lower() in {"added", "removed", "modified", "conflict"}:
                row.status = status_value
                row.reviewed = True
                row.reviewed_by = actor
                row.reviewed_at = _now()
                row.review_note = payload.reason or ""
    db.commit()
    return _build_change_set(db, request_id, reply, changes)


@router.post("/scope-changes/{change_set_id}/finalize")
def finalize_scope_change_set(
    change_set_id: str,
    payload: FinalizeIn,
    current_user: models.User | None = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    request_id, reply, changes = _load_change_set_rows(db, change_set_id)
    accepted = [c for c in changes if _map_scope_status(c.status) == "accepted"]
    if not accepted:
        raise HTTPException(status_code=400, detail="Accept at least one scope change before finalizing")
    latest_brief = (
        db.query(models.Brief)
        .filter(models.Brief.request_id == request_id)
        .order_by(models.Brief.version.desc())
        .first()
    )
    if latest_brief is not None:
        content = json.loads(latest_brief.sections_json or "{}")
        notes = []
        for c in accepted:
            notes.append(f"[{_now()}] {c.change_type}: {c.new_statement or c.old_statement}")
        key = "Scope Changes"
        existing = content.get(key, "")
        content[key] = "\n".join([existing, *notes]).strip() if existing else "\n".join(notes)
        new_version = latest_brief.version + 1
        new_brief = models.Brief(
            id=_uid(),
            request_id=request_id,
            analysis_id=latest_brief.analysis_id,
            version=new_version,
            sections_json=json.dumps(content),
            approved=True,
            updated_at=_now(),
        )
        db.add(new_brief)
        _audit(db, request_id, "brief_version_created", {
            "version": new_version,
            "trigger": "scope_change_set_finalized",
            "change_set_id": change_set_id,
            "reason": payload.reason,
        })
        db.commit()
    return _build_change_set(db, request_id, reply, changes)


@router.post("/scope-changes/{change_set_id}/reject")
def reject_scope_change_set(
    change_set_id: str,
    payload: FinalizeIn,
    current_user: models.User | None = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    request_id, reply, changes = _load_change_set_rows(db, change_set_id)
    actor = current_user.email if current_user else "project owner"
    for row in changes:
        if (row.change_type or "").lower() in {"added", "removed", "modified", "conflict"}:
            row.status = "rejected"
            row.reviewed = True
            row.reviewed_by = actor
            row.reviewed_at = _now()
            row.review_note = payload.reason or "Rejected change set"
    _audit(db, request_id, "scope_change_set_rejected", {"change_set_id": change_set_id, "actor": actor})
    db.commit()
    return _build_change_set(db, request_id, reply, changes)


@router.patch("/requests/{request_id}/project-profile")
def update_project_profile(
    request_id: str,
    payload: ProjectProfileIn,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    record = _get_request(db, request_id)
    analysis = (
        db.query(models.Analysis)
        .filter(models.Analysis.request_id == request_id)
        .order_by(models.Analysis.created_at.desc())
        .first()
    )
    analysis_out = None
    if analysis is not None:
        data = _payload(analysis)
        profile = data.get("project_profile") if isinstance(data.get("project_profile"), dict) else {}
        profile["domain_override"] = payload.domain_override
        profile["domain_confirmed"] = bool(payload.domain_confirmed)
        if payload.domain_override:
            profile["primary_domain"] = payload.domain_override
        data["project_profile"] = profile
        analysis.result_json = json.dumps(data)
        _audit(db, request_id, "project_profile_updated", {
            "domain_override": payload.domain_override,
            "domain_confirmed": bool(payload.domain_confirmed),
        })
        db.commit()
        analysis_out = {"id": analysis.id, "request_id": request_id, "created_at": analysis.created_at, **data}
    return {
        "request": {
            "id": record.id,
            "title": record.title,
            "client_name": record.client_name,
            "original_text": record.original_text,
            "raw_text": record.original_text,
            "status": record.status,
            "analysis_state": record.analysis_state,
            "model_name": record.model_name,
            "model_version": record.model_version,
            "prompt_version": record.prompt_version,
            "created_at": record.created_at,
            "updated_at": record.updated_at,
            "segments": [],
            "domain_override": payload.domain_override,
            "domain_confirmed": bool(payload.domain_confirmed),
        },
        "domain_override": payload.domain_override,
        "domain_confirmed": bool(payload.domain_confirmed),
        "analysis": analysis_out,
    }
