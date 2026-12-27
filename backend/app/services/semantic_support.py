"""Semantic-support validation: deterministic evidence first, NLI advisory second.

An NLI score is never proof of client intent. It can only refine a requirement
whose exact quote has already been found in the original source. If the cross
encoder is unavailable, English rules remain as a clearly labelled fallback.
"""

from __future__ import annotations

import re
import threading
from typing import Any

from app.config import get_settings
from app.services.evidence import verified

STOPWORDS = {
    "a", "an", "the", "is", "are", "be", "to", "of", "and", "or", "in", "on", "for",
    "with", "this", "that", "it", "as", "at", "by", "from", "has", "have", "should",
    "must", "will", "can",
}

_LOCK = threading.Lock()
_MODEL: Any = None
_MODEL_ERROR: str = ""
_MODEL_ID: str = ""


def _stem(word: str) -> str:
    if len(word) > 4 and word.endswith("ies"):
        return word[:-3] + "y"
    if len(word) > 3 and word.endswith("s") and not word.endswith("ss"):
        return word[:-1]
    return word


def _words(text: str) -> set[str]:
    return {_stem(w) for w in re.findall(r"[a-z]{3,}", text.lower()) if w not in STOPWORDS}


def _overlap(statement: str, quote: str) -> str:
    if not quote:
        return "unsupported"
    if quote.lower() in statement.lower() or statement.lower() in quote.lower():
        return "supported"
    statement_words, quote_words = _words(statement), _words(quote)
    if not quote_words:
        return "weak"
    ratio = len(statement_words & quote_words) / len(quote_words)
    if ratio >= 0.5:
        return "supported"
    if ratio >= 0.25:
        return "weak"
    return "unsupported"


def _get_model() -> tuple[Any | None, str]:
    global _MODEL, _MODEL_ERROR, _MODEL_ID
    settings = get_settings()
    if _MODEL is not None:
        return _MODEL, ""
    if _MODEL_ERROR:
        return None, _MODEL_ERROR
    with _LOCK:
        if _MODEL is not None:
            return _MODEL, ""
        if _MODEL_ERROR:
            return None, _MODEL_ERROR
        try:
            from sentence_transformers import CrossEncoder

            _MODEL = CrossEncoder(settings.nli_model)
            _MODEL_ID = settings.nli_model
        except Exception as exc:
            _MODEL_ERROR = f"{type(exc).__name__}: {exc}"
            return None, _MODEL_ERROR
        return _MODEL, ""


def model_health() -> dict[str, Any]:
    settings = get_settings()
    if not settings.nli_enabled:
        return {
            "enabled": False,
            "model": settings.nli_model,
            "revision": settings.nli_revision,
            "validation_state": "disabled",
            "loaded": False,
            "error": "",
            "fallback": "deterministic_overlap",
        }
    model, error = _get_model()
    return {
        "enabled": True,
        "model": settings.nli_model,
        "revision": settings.nli_revision,
        "validation_state": settings.nli_validation_state,
        "loaded": model is not None,
        "error": error,
        "fallback": "deterministic_overlap",
    }


def _nli_scores(model: Any, premise: str, hypothesis: str) -> tuple[dict[str, float], list[str]]:
    raw_labels = {int(k): str(v).lower() for k, v in model.config.id2label.items()}
    labels = [raw_labels.get(i, f"label_{i}") for i in range(len(raw_labels) or 3)]
    if "entailment" not in labels:
        labels = ["contradiction", "entailment", "neutral"]
    probs = model.predict([(premise[:4000], hypothesis[:2000])], apply_softmax=True)[0]
    return {label: float(score) for label, score in zip(labels, probs)}, labels


def assess(
    statement: str,
    quote: str | None,
    context: str = "",
    language: str = "en",
    raw_text: str = "",
    evidence: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Return a semantic-support assessment with model metadata and fallback state."""
    settings = get_settings()
    detail: dict[str, Any] = {
        "method": "deterministic_overlap",
        "model": None,
        "model_revision": None,
        "validation_state": "deterministic_fallback",
        "nli_label": None,
        "scores": {},
        "note": "",
        "contradiction_suggested": False,
    }

    if not quote:
        return {"label": "unsupported", **detail}

    # Order 1–3: exact quotation, offsets and source segment verification.
    if raw_text and quote not in raw_text:
        detail["note"] = "Quote was not found verbatim in the original source."
        return {"label": "unsupported", **detail}
    if evidence and not all(verified(e) for e in evidence):
        detail["note"] = "Evidence offsets/schema failed verification."
        return {"label": "unsupported", **detail}

    deterministic = _overlap(statement, quote)
    if not settings.nli_enabled:
        detail["note"] = "NLI disabled by configuration; deterministic fallback used."
        return {"label": deterministic, **detail}

    # English cross-encoders are not claimed to work for Hindi/Marathi.
    if language not in {"en", "latin", "und", ""}:
        detail["note"] = (
            f"Language '{language}' is not supported by the configured English NLI model; "
            "deterministic fallback used."
        )
        return {"label": deterministic, **detail}

    model, error = _get_model()
    if model is None:
        detail["note"] = f"NLI unavailable ({error}); deterministic fallback used."
        return {"label": deterministic, **detail}

    premise = quote if not context else f"{quote}\nContext: {context}"
    try:
        scores, _labels = _nli_scores(model, premise, statement)
    except Exception as exc:
        detail["note"] = f"NLI inference failed ({type(exc).__name__}: {exc}); deterministic fallback used."
        return {"label": deterministic, **detail}

    entail = scores.get("entailment", 0.0)
    contra = scores.get("contradiction", 0.0)
    detail.update(
        {
            "method": "cross_encoder_nli",
            "model": settings.nli_model,
            "model_revision": settings.nli_revision,
            "validation_state": settings.nli_validation_state,
            "nli_label": max(scores, key=scores.get) if scores else None,
            "scores": {k: round(v, 4) for k, v in scores.items()},
        }
    )

    if contra >= settings.nli_contradiction_threshold:
        detail["contradiction_suggested"] = True
        detail["note"] = "NLI contradiction score exceeded the calibrated threshold."
        return {"label": "unsupported", **detail}
    if entail >= settings.nli_entailment_threshold:
        detail["note"] = "NLI entailment score exceeded the calibrated threshold."
        return {"label": "supported", **detail}
    # NLI was neutral/uncertain. Short noun-phrase restatements such as
    # "Online payments" over the quote "payment" are routinely scored neutral
    # by English NLI models, so do not treat neutral as evidence of absence.
    # Defer to the exact-quote deterministic check and label the path clearly.
    detail["method"] = "cross_encoder_nli_neutral_overlap_fallback"
    detail["note"] = (
        "NLI was neutral/uncertain; exact-quote deterministic overlap used as a labelled fallback."
    )
    return {"label": deterministic, **detail}


def review(
    statement: str,
    quote: str | None,
    context: str = "",
    language: str = "en",
    raw_text: str = "",
    evidence: list[dict[str, Any]] | None = None,
) -> str:
    """Backward-compatible label accessor: supported | weak | unsupported."""
    return assess(statement, quote, context, language, raw_text, evidence)["label"]


def review_requirements(
    requirements: list[dict[str, Any]],
    raw_text: str = "",
    segments: list[dict[str, Any]] | None = None,
    language: str = "en",
) -> list[dict[str, Any]]:
    code = language if isinstance(language, str) else language.get("code", "en")
    for req in requirements:
        if str(req.get("id", "")).startswith("ml_") and req.get("quote_found"):
            req["semantic_support"] = "supported"
            req["semantic_support_detail"] = {
                "method": "multilingual_lexicon_rule",
                "model": None,
                "validation_state": "deterministic_verified",
                "nli_label": None,
                "scores": {},
                "note": "Verified exact-offset multilingual capability cue; English NLI is not applied to non-English text.",
                "contradiction_suggested": False,
            }
            continue
        quote = req.get("quote") or ""
        segment_text = ""
        for seg in segments or []:
            if quote and quote in seg.get("text", ""):
                segment_text = seg.get("text", "")
                break
        result = assess(
            req.get("statement", ""),
            quote,
            context=segment_text,
            language=code,
            raw_text=raw_text,
            evidence=req.get("evidence", []),
        )
        req["semantic_support"] = result["label"]
        req["semantic_support_detail"] = {k: v for k, v in result.items() if k != "label"}
        if result.get("contradiction_suggested"):
            req["nli_contradiction"] = True
    return requirements
