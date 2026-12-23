"""Brief edits are append-only versions that can be compared side by side."""

from fastapi.testclient import TestClient

from app.database import init_db
from app.main import app
from tests.test_studio_integration import _create_project

init_db()


def test_brief_saves_create_immutable_versions():
    with TestClient(app) as client:
        request_id = _create_project(client, title="Brief versions")
        brief = client.get(f"/api/requests/{request_id}/brief").json()
        first_version = brief["version"]
        content = dict(brief["content"])
        key = next(iter(content))
        content[key] = f"{content[key]}\nReviewed by QA." 

        saved = client.patch(f"/api/requests/{request_id}/brief", json={"content": content})
        assert saved.status_code == 200, saved.text
        assert saved.json()["version"] == first_version + 1

        versions = client.get(f"/api/requests/{request_id}/brief/versions").json()
        assert [item["version"] for item in versions][-2:] == [first_version, first_version + 1]

        old = client.get(f"/api/requests/{request_id}/brief/versions/{first_version}").json()
        assert old["content"][key] != content[key], "older versions must stay immutable"

        # Saving identical content again does not create another version.
        again = client.patch(f"/api/requests/{request_id}/brief", json={"content": content}).json()
        assert again["version"] == first_version + 1

        missing = client.get(f"/api/requests/{request_id}/brief/versions/9999")
        assert missing.status_code == 404
