import re

# Read the extractor file
with open('app/services/extractor.py', 'r') as f:
    content = f.read()

# The additional rules to append (as raw strings, the \\\\b becomes \\b in the file)
additional_rules = '''(
    r"\\b(?:register|sign up)\\b", "user_auth", "User registration", "feature"),
    (r"\\b(?:browse|view products|view menu)\\b", "catalog", "Product browsing", "feature"),
    (r"\\b(?:create|add|make)\\b", "feature", "New feature", "feature"),
    (r"\\b(?:assign|allocate|delegate)\\b", "responsibility", "Task assignment", "responsibility"),
    (r"\\b(?:track|monitor)\\b", "feature", "Progress tracking", "feature"),
    (r"\\b(?:manage|administer|supervise)\\b", "responsibility", "Role management", "responsibility"),
    (r"\\b(?:provide|supply|deliver)\\b", "responsibility", "Resource provision", "responsibility"),
    (r"\\b(?:deadline|due date|by)\\b", "date", "Delivery deadline", "date"),
    (r"\\b(?:within|in|by|under)\\s+\\d+\\s*(days?|weeks?|months?)\\b", "date", "Timeline constraint", "date"),
    (r"\\b(?:secure|security|encrypt|gdpr|hipaa)\\b", "compliance", "Security requirement", "constraint"),
    (r"\\b(?:budget|cost)\\s+(?:is|of|under|around)?\\s*\\$?\\b\\d+\\b", "budget", "Budget constraint", "constraint"),
)'''

# Find the position of the last ] in FEATURE_RULES
# We need to find where the FEATURE_RULES list ends
# Look for the pattern and add rules before the closing bracket

# Strategy: find ] that closes FEATURE_RULES
# The FEATURE_RULES list starts with "FEATURE_RULES: list" and ends with ]
lines = content.split('\\n')
in_rules = False
brace_count = 0
last_brace_pos = -1
for i, line in enumerate(lines):
    if 'FEATURE_RULES:' in line:
        in_rules = True
    if in_rules:
        brace_count += line.count('{') - line.count('}')
        if brace_count == 0 and last_brace_pos == -1:
            last_brace_pos = i

print(f"FEATURE_RULES closes at line {last_brace_pos + 1}")

# Insert the new rules before the closing bracket
new_lines = lines[:last_brace_pos] + [additional_rules.rstrip()] + lines[last_brace_pos:]
new_content = '\\n'.join(new_lines)

with open('app/services/extractor.py', 'w') as f:
    f.write(new_content)

print("Successfully added new feature rules to extractor.py")