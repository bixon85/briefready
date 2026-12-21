import pytest

from tests.run_cases import CASES, check_case


@pytest.mark.parametrize("case", CASES, ids=[case["id"] for case in CASES])
def test_labelled_case(case: dict) -> None:
    ok, note = check_case(case)
    assert ok, note
