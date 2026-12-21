"""Split a raw client brief into traceable segments with exact character offsets.

spaCy sentence segmentation is used when the model is available; a deterministic
regex segmenter is the fallback. Offsets are always computed on the original text.
"""

import re
from typing import Any

_SENTENCE = re.compile(r"[^.!?]+(?:[.!?]+|$)")
_ABBREV = {"e.g", "i.e", "mr", "mrs", "dr", "vs", "etc", "st", "inc"}

_nlp = None
try:
    import spacy

    _nlp = spacy.load("en_core_web_sm", disable=["ner", "tagger", "lemmatizer", "attribute_ruler"])
    if "sentencizer" not in _nlp.pipe_names:
        _nlp.add_pipe("sentencizer")
except Exception:
    _nlp = None


def engine_name() -> str:
    return "spacy:en_core_web_sm" if _nlp is not None else "regex"


def _regex_segments(text: str) -> list[dict[str, Any]]:
    segments: list[dict[str, Any]] = []
    line_start = 0
    counter = 0
    for line in text.split("\n"):
        line_end = line_start + len(line)
        if line.strip():
            chunks: list[tuple[int, int, str]] = []
            for m in _SENTENCE.finditer(line):
                chunks.append((m.start(), m.end(), m.group(0)))
            merged: list[tuple[int, int, str]] = []
            for start, end, chunk in chunks:
                stripped = chunk.strip().rstrip(".!?").lower()
                if merged and stripped in _ABBREV:
                    ps, _, pt = merged[-1]
                    merged[-1] = (ps, end, pt + chunk)
                else:
                    merged.append((start, end, chunk))
            for start, end, chunk in merged:
                left = len(chunk) - len(chunk.lstrip())
                right = len(chunk.rstrip())
                clean = chunk[left:right]
                if clean:
                    counter += 1
                    segments.append(
                        {
                            "id": f"s{counter}",
                            "text": clean,
                            "start": line_start + start + left,
                            "end": line_start + start + right,
                        }
                    )
        line_start = line_end + 1
    return segments


def segment(text: str) -> list[dict[str, Any]]:
    """Return segments with {id, text, start, end} using offsets into *text*."""
    if _nlp is not None:
        try:
            doc = _nlp(text)
            segments = []
            for index, sentence in enumerate(doc.sents, start=1):
                clean = sentence.text.strip()
                if not clean:
                    continue
                start = sentence.start_char + (len(sentence.text) - len(sentence.text.lstrip()))
                end = sentence.end_char - (len(sentence.text) - len(sentence.text.rstrip()))
                segments.append({"id": f"s{index}", "text": clean, "start": start, "end": end})
            if segments:
                return segments
        except Exception:
            pass
    return _regex_segments(text)


def segment_text(segments: list[dict[str, Any]]) -> str:
    """Reconstruct a readable document from segments."""
    return "\n".join(s["text"] for s in segments)
