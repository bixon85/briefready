"""Regression tests for the three priority improvements audit."""

from app.services.brief import compose_brief
from app.services.pipeline import analyze
from app.services.scope_comparison import compare_scope


def test_imp1_brief_displays_answers_and_excludes_answered_questions():
    result = analyze(
        "Build an e-commerce website with online payments. Customers can browse products and purchase items."
    )
    qs = list(result["questions"])
    assert qs
    q0 = dict(qs[0])
    q0["answer"] = "Use Razorpay for UPI and cards"
    q0["status"] = "answered"
    q0["resolved"] = True
    q0["resolution_source"] = "human_answer"
    updated_qs = [q0] + qs[1:]

    brief = compose_brief("Shop", "Client", result["requirements"], updated_qs, result["radar"])
    assert "Use Razorpay for UPI and cards" in brief["confirmed_scope"]
    assert "Use Razorpay for UPI and cards" in brief["answered_decisions"]
    assert q0["text"] not in brief["clarification_questions"]
    assert q0["text"] not in brief["open_questions"]


def test_imp2_scope_ledger_pairs_launch_date_change_and_avoids_cancel_false_removal():
    base_text = (
        "Build a web app for booking appointments. Launch date is 15 March 2027. "
        "Patients can book appointments."
    )
    reply_text = (
        "Update: Launch date is now 1 May 2027. Patients can book and cancel appointments."
    )
    base_a = analyze(base_text)
    new_a = analyze(reply_text)
    diff = compare_scope("req-demo", base_a, new_a, 1, 2, client_reply_text=reply_text)

    modified = diff["modified"]
    assert any(
        "15 march 2027" in (m.get("old_statement") or "").lower()
        and "1 may 2027" in (m.get("new_statement") or "").lower()
        for m in modified
    ), f"Expected date change in modified, got: {modified}"

    removed = diff["removed"]
    assert not any("booking" in (r.get("old_statement") or "").lower() for r in removed), (
        f"False removal on 'book and cancel appointments': {removed}"
    )

    raised = [d["question"].lower() for d in diff["decision_changes"]["newly_raised"]]
    assert "who are the target users of this application?" not in raised
    assert "how many pages or screens should the application include at launch?" not in raised


def test_imp3_calendar_date_contradiction_detected():
    text = (
        "Build a college portal for students. Launch date is 15 March 2027. "
        "We also must launch on 20 April 2027."
    )
    res = analyze(text)
    conflicts = [f for f in res["findings"] if f["type"] == "conflict"]
    assert any("15 March 2027" in f["title"] and "20 April 2027" in f["title"] for f in conflicts), conflicts


def test_imp3_hinglish_negative_exclusion_and_open_decision_preserved():
    text = "Build a college portal for students. Public profile nahi chahiye."
    res = analyze(text)
    exclusions = [r for r in res["requirements"] if r.get("type") == "exclusion" or r.get("exclusion")]
    assert any("public profile" in r["statement"].lower() for r in exclusions), res["requirements"]
    for ex in exclusions:
        assert text[ex["start_char"]:ex["end_char"]] == ex["quote"]

    mixed = "हमें एक ई-कॉमर्स वेबसाइट चाहिए जिसमें लॉगिन हो. Payment gateway decide nahi hua."
    res2 = analyze(mixed)
    confirmed_stmts = [r["statement"].lower() for r in res2["requirements"] if r["status"] == "confirmed"]
    assert "online payments" not in confirmed_stmts, confirmed_stmts
    assert "user login" in confirmed_stmts, confirmed_stmts
