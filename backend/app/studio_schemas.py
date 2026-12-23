from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class PlanningSessionCreate(BaseModel):
    request_id: str | None = None


class PlanMessageIn(BaseModel):
    content: str = Field(min_length=1, max_length=8000)
    role: str = "user"


class PlanAnswerIn(BaseModel):
    question_id: str | None = None
    question: str = ""
    answer: str = Field(min_length=1, max_length=8000)
    source: str = "user"


class PlanApproveIn(BaseModel):
    approved_by: str = "project owner"


class SrsUpdateIn(BaseModel):
    sections: list[dict[str, Any]] | None = None
    functional_requirements: list[dict[str, Any]] | None = None
    tbd_list: list[dict[str, Any]] | None = None
    traceability: list[dict[str, Any]] | None = None
    meta: dict[str, Any] | None = None
    revisions: list[dict[str, Any]] | None = None
    note: str = ""
    author: str = "project owner"
    allow_approved_edit: bool = False


class PromptGenerateIn(BaseModel):
    srs_id: str | None = None


class PromptGroupPatch(BaseModel):
    model_config = ConfigDict(extra="allow")


class BuildApproveIn(BaseModel):
    build_id: str


class BuildStartIn(BaseModel):
    build_id: str | None = None


class FileUpdateIn(BaseModel):
    content: str
    note: str = "Manual edit"


class FileRestoreIn(BaseModel):
    version: int = Field(ge=1)


class BuildChatIn(BaseModel):
    instruction: str = Field(min_length=1, max_length=4000)


class TestRunIn(BaseModel):
    build_id: str | None = None


class ZipExportIn(BaseModel):
    build_id: str | None = None


class DeployIn(BaseModel):
    build_id: str | None = None
    approved: bool = False
    approval_text: str = ""
    target: str = ""


class ProviderTestIn(BaseModel):
    mode: str = "health"


class CredentialIn(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    api_key: str = Field(min_length=1)
    validate_key: bool = Field(default=False, alias="validate")


class AISettingsPatch(BaseModel):
    model_config = ConfigDict(extra="allow")
