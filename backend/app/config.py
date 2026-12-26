from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "sqlite:///./briefready.db"
    llm_provider: str = "openai"
    llm_api_key: str = ""
    llm_base_url: str = ""
    llm_model: str = "gpt-4o-mini"
    model_name: str = "deterministic-v1"
    model_version: str = "1.0.0"
    prompt_version: str = "v2"
    max_input_chars: int = 8000
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    nli_enabled: bool = True
    nli_model: str = "cross-encoder/nli-deberta-v3-xsmall"
    nli_revision: str = "a150876415327c80daeff35ca6f68f5ed8cf5c24"
    nli_validation_state: str = "benchmarked_holdout_12_authored"
    nli_entailment_threshold: float = 0.35
    nli_contradiction_threshold: float = 0.8
    pricing_file: str = "evaluations/datasets/model_pricing.json"
    secret_key_file: str = ".briefready_secret_key"
    generated_projects_dir: str = ".generated_projects"
    exports_dir: str = ".exports"
    deploy_target_url: str = ""
    openai_base_url: str = "https://api.openai.com/v1"
    openai_api_key: str = ""
    xai_base_url: str = "https://api.x.ai/v1"
    xai_api_key: str = ""
    gemini_base_url: str = "https://generativelanguage.googleapis.com/v1beta"
    gemini_api_key: str = ""
    preview_timeout_seconds: int = 20
    build_timeout_seconds: int = 120
    auto_fix_max_cycles: int = 3
    # Improvement 3: collaborative workspaces.
    # auth_required=false keeps the original single-user local MVP working;
    # auth_required=true makes every protected /api route require a Bearer token.
    auth_required: bool = False
    session_ttl_hours: int = 24
    invitation_ttl_days: int = 7

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def origins(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
