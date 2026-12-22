with open('app/services/extractor.py', 'r') as f:
    content = f.read()

last_bracket = content.rfind(']')
if last_bracket >= 0:
    new_rules = '''

    # Additional feature rules for missing patterns
    (r\"\\\\b(?:register|sign up)\\\", \"user_auth\", \"User registration\", \"feature\"),
    (r\"\\\\b(?:browse|view products|view menu)\\\", \"catalog\", \"Product browsing\", \"feature\"),
    (r\"\\\\b(?:create|add|make)\\\", \"feature\", \"New feature\", \"feature\"),
    (r\"\\\\b(?:assign|allocate|delegate)\\\", \"responsibility\", \"Task assignment\", \"responsibility\"),
    (r\"\\\\b(?:track|monitor)\\\", \"feature\", \"Progress tracking\", \"feature\"),
    (r\"\\\\b(?:manage|administer|supervise)\\\", \"responsibility\", \"Role management\", \"responsibility\"),
    (r\"\\\\b(?:provide|supply|deliver)\\\", \"responsibility\", \"Resource provision\", \"responsibility\"),
    (r\"\\\\b(?:deadline|due date|by)\\b\", \"date\", \"Delivery deadline\", \"date\"),
    (r\"\\\\b(?:within|in|by|under)\\\\s+\\\\d+\\\\s*(days?|weeks?|months?)\\\", \"date\", \"Timeline constraint\", \"date\"),
    (r\"\\\\b(?:secure|security|encrypt|gdpr|hipaa)\\\", \"compliance\", \"Security requirement\", \"constraint\"),
    (r\"\\\\b(?:budget|cost)\\\\s+(?:is|of|under|around)?\\\\s*\\\\$?\\\\b\\\\d+\\\\b\", \"budget\", \"Budget constraint\", \"constraint\"),
'''
    new_content = content[:last_bracket] + new_rules + content[last_bracket:]
    with open('app/services/extractor.py', 'w') as f:
        f.write(new_content)
    print('Successfully appended new FEATURE_RULES')
else:
    print('Could not find closing bracket')
"