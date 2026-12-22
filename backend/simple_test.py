import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# Disable NLI to avoid loading sentence_transformers
os.environ["NLI_ENABLED"] = "false"

from app.services.pipeline import analyze

result = analyze("Build a website for a bakery. Customers should be able to order cakes online.", title="Bakery Website", client_name="")
print("Engine:", result.get("engine"))
print("Requirements:", len(result.get("requirements", [])))
print("Findings:", len(result.get("findings", [])))
print("Questions:", len(result.get("questions", [])))
for req in result.get("requirements", [])[:5]:
    print(f"  - {req.get('statement')} [{req.get('status')}] quote='{req.get('quote')}'")
print("SUCCESS")