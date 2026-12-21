# Reference repository notes

Per README section 3, the five repository URLs were not freshly verified. They
were **not cloned into this project** and no code from them is used. The rules
engine in `backend/app/services/` was written independently with standard
Python. Treat the entries below as study references only.

| Repo | License (as reported, unverified) | What was learned | Reimplemented? |
|---|---|---|---|
| Ambiguity-Compiler | MIT | Vague-term categories and the idea of an explanation per finding | Yes — independent lexicon with four-part explanations in `rules.py` |
| Coherence | MIT | Contradiction detection needs paired quotes | Yes — rule-based deadline/contradiction detector in `rules.py`; no 250 MB NLI model used |
| req-check | Apache-2.0 | Consistency/completeness framing | Concept only; not integrated |
| ethos | Apache-2.0 | Evidence verification must check the cited quote exists in source | Yes — `evidence.py` |
| reqo | Apache-2.0 | Immutable baselines for Living Scope Ledger | No — Round 3, still planned |

## Libraries actually used

- FastAPI, Pydantic v2, SQLAlchemy, httpx, pytest (MIT/BSD) — installed via `requirements.txt`.
- Next.js, React, Tailwind, lucide-react, Tiptap (MIT) — installed via `package.json`.

No AGPL code (e.g. Marreq) is used. Archived `diff-match-patch` is not used.
