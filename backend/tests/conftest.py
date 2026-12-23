import os
import tempfile

# Tests use an isolated SQLite file, never the workspace database.
_TEST_DB_DIR = tempfile.mkdtemp(prefix="briefready-tests-")
os.environ["DATABASE_URL"] = f"sqlite:///{os.path.join(_TEST_DB_DIR, 'briefready-test.db')}"

# CI / normal test runs stay deterministic and free. Set BRIEFREADY_TEST_OLLAMA=1
# to exercise the real local Ollama gateway manually.
if os.environ.get("BRIEFREADY_TEST_OLLAMA") != "1":
    # Force, not setdefault: optional plugins may initialise settings before
    # conftest runs, and CI must never spend minutes waiting on a local model.
    os.environ["LLM_PROVIDER"] = "none"
    os.environ["LLM_API_KEY"] = ""
    os.environ["LLM_BASE_URL"] = ""

# Tests must never see (or call) real provider credentials from a developer's
# backend/.env. Empty env vars take priority over the dotenv file.
for _provider_key in ("OPENAI_API_KEY", "XAI_API_KEY", "GEMINI_API_KEY"):
    os.environ[_provider_key] = ""
