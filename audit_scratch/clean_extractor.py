from pathlib import Path

p = Path("backend/app/services/extractor.py")
s = p.read_text(encoding="utf-8")
s = s.replace('"Additional feature rules appended"', "")
p.write_text(s.rstrip() + "\n", encoding="utf-8")
print("done")
