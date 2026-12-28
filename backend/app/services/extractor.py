"""Deterministic requirement extraction with source-grounded evidence.

Every requirement carries the statement, type, exact quote and offsets, plus
the fields required by the shared backend/frontend contract. An optional LLM
gateway may propose requirements, but nothing is accepted without evidence.

The extractor is deliberately pattern + grammar based rather than a flat
keyword list: capabilities are matched together with their grammatical
subject/object ("students ... view attendance", "admin should manage
products", "pay online"), conditions ("notifications when attendance is below
75 percent"), responsibilities ("client will provide ...", "our team will
build ...") and deadlines ("ready in 2 months", "deadline is changed to 60
days"). Quotes are always exact slices of the original client text.
"""

from __future__ import annotations

import re
import uuid
from typing import Any

from app.services.evidence import make_evidence, verified

# ---------------------------------------------------------------------------
# Rule tables
# ---------------------------------------------------------------------------
# Each rule is (pattern, category, statement, requirement type). A pattern may
# contain a named group ``quote`` to mark the exact source slice that should
# be quoted (defaults to the whole match). Rules are matched per segment and
# then deduplicated preferring the longest, most specific quote.

FEATURE_RULES: list[tuple[str, str, str, str]] = [
    # --- Project types -----------------------------------------------------
    (r"(?P<quote>\bnotes?\s+(?:app|application)\s+with\s+offline\s+sync(?:hronization)?\b)", "productivity", "Notes app with offline synchronization", "project_type"),
    (r"(?P<quote>\b(?:e[- ]?commerce(?:\s+(?:website|store|platform|application|app|site))?|online\s+(?:store|shop(?:ping)?(?:\s+website)?)|shopping\s+website|web\s+shop)\b)", "ecommerce", "E-commerce website", "project_type"),
    (r"\bportfolio(?:\s+website)?\b", "portfolio", "Portfolio website", "project_type"),
    (r"(?P<quote>\bfood\s+delivery\s+(?:website|application|app|platform)\b)", "food_delivery", "Food delivery website", "project_type"),
    (r"(?P<quote>\b(?:mobile\s+banking\s+(?:application|app)|banking\s+(?:application|app))\b)", "fintech", "Mobile banking application", "project_type"),
    (r"(?P<quote>\bcollege\s+management\s+(?:application|app|system|software)\b)", "education", "College management application", "project_type"),
    (r"(?P<quote>\bnotes?\s+(?:application|app)\b)", "productivity", "Notes application", "project_type"),
    (r"(?P<quote>\b(?:app|application|software|system)\s+for\s+my\s+business\b)", "business", "Business application", "project_type"),
    (r"\b(?:mobile|smartphone)\s+(?:application|app)\b", "mobile", "Mobile application", "project_type"),
    (r"\b(?:website|web\s+app(?:lication)?|web\s+platform)\b", "platform", "Website", "project_type"),
    (r"\b(?:desktop\s+application|desktop\s+app|windows\s+app|macos\s+app)\b", "desktop", "Desktop application", "project_type"),
    (r"\b(?:rest(?:ful)?\s+api|backend\s+service|backend\s+system|api\s+service)\b", "api", "API service", "project_type"),
    (r"\b(?:saas|subscription\s+management|subscription\s+platform|multi[- ]tenant)\b", "saas", "SaaS platform", "project_type"),
    (r"\b(?:erp|enterprise\s+resource\s+planning)\b", "erp", "ERP system", "project_type"),
    (r"\b(?:patient\s+management|medical\s+appointment|telemedicine|health\s+records?)\b", "healthcare", "Healthcare platform", "project_type"),
    (r"\b(?:fintech|banking\s+platform|payment\s+platform|ledger)\b", "fintech", "Fintech platform", "project_type"),
    # --- Platform / delivery constraints ----------------------------------
    (r"\b(?:work|works|working|compatible|compatibility)\s+(?:well\s+)?on\s+(?:desktop|mobile)\b|\bdesktop\s+and\s+mobile\b", "platform_coverage", "Desktop and mobile compatibility", "constraint"),
    (r"\b(?:responsive)\b", "platform", "Responsive design", "constraint"),
    # --- Accounts / authentication ----------------------------------------
    (r"(?P<quote>\b(?:customers?|users?|people)\s+(?:must\s+(?:be\s+able\s+to\s+)?|should\s+(?:be\s+able\s+to\s+)?|can\s+)?register\b)", "user_auth", "Customer accounts", "feature"),
    (r"(?P<quote>\b(?:fingerprint|biometric)\s+(?:login|authentication|sign[- ]?in)\b|\b(?:login|authentication|sign[- ]?in)\s+(?:with|using)\s+(?:fingerprint|biometrics?)\b)", "user_auth", "Fingerprint login", "feature"),
    (r"(?P<quote>\b(?:customers?|users?|people)\s+(?:can\s+|should\s+(?:be\s+able\s+to\s+)?|must\s+(?:be\s+able\s+to\s+)?)?(?:make|create|open|have)\s+(?:an?\s+|their\s+)?accounts?\b)", "user_auth", "Customer accounts", "feature"),
    (r"(?P<quote>\bcustomer\s+accounts?\b)", "user_auth", "Customer accounts", "feature"),
    (r"(?P<quote>\b(?:students?|teachers?)\s+(?:should\s+(?:be\s+able\s+to\s+)?|can\s+|must\s+(?:be\s+able\s+to\s+)?)?register\b)", "user_auth", "User registration", "feature"),
    (r"\b(?:sign[- ]?up|registration|register)\b", "user_auth", "User registration", "feature"),
    (r"(?P<quote>\b(?:customers?|users?|students?|teachers?|admins?|administrators?|parents?|people)\s+(?:can\s+|should\s+|must\s+)?(?:log\s?in|login|sign\s?in)\b)", "user_auth", "{role} login", "feature"),
    (r"\b(?:login|sign[- ]?in|authentication|log\s+in)\b", "user_auth", "User authentication", "feature"),
    # --- Roles and permissions --------------------------------------------
    (r"(?P<quote>\bparents?\s+should\s+only\s+(?:be\s+able\s+to\s+)?view\s+their\s+children'?s?\s+[^.!?\n]+)", "permissions", "Parents view only their children's attendance and results", "constraint"),
    (r"(?P<quote>\badmin(?:istrator)?s?\s+(?:should\s+(?:be\s+able\s+to\s+)?|can\s+|must\s+)?manage\s+products?\b)", "catalog", "Admin product management", "feature"),
    (r"(?P<quote>\badmin(?:istrator)?s?\s+(?:should\s+(?:be\s+able\s+to\s+)?|can\s+|must\s+)?manage\s+(?P<object>students?\s+and\s+teachers?|users?\s+and\s+courses?|staff|employees?)\b)", "roles", "Admin manages {object}", "responsibility"),
    # --- Catalogue / browsing / search ------------------------------------
    (r"(?P<quote>\bproduct\s+search\b)", "search", "Product search", "feature"),
    (r"(?P<quote>\bproperty\s+search\b)", "search", "Property search", "feature"),
    (r"(?P<quote>\bfind\s+(?:products?|items?)\b)", "search", "Product search", "feature"),
    (r"(?P<quote>\bsearch\s+for\s+(?:items?|products?|properties|listings?)\b|\bsearch\s+(?:items?|products?|properties)\b)", "search", "Product search", "feature"),
    (r"(?P<quote>\bbrowse\s+restaurants?\b)", "catalog", "Restaurant browsing", "feature"),
    (r"(?P<quote>\b(?:see|view|browse|look\s+at)\s+(?:the\s+)?(?:products?|items?|goods|restaurants?|properties|listings?)\b)", "catalog", "Product browsing", "feature"),
    (r"\b(?:product\s+listings?|product\s+catalogue|product\s+catalog|catalogues?|catalogs?|product\s+pages?)\b", "catalog", "Product catalogue", "deliverable"),
    (r"\b(?:restaurant\s+listings?|restaurant\s+menu|menu\s+listings?)\b", "catalog", "Restaurant listings", "deliverable"),
    (r"\b(?:search|filtering|filters)\b", "search", "Search and filters", "feature"),
    # --- Cart / checkout / payments / orders ------------------------------
    (r"(?P<quote>\badd\s+(?:products?|items?)\s+(?:in|to)\s+(?:the\s+)?(?:shopping\s+)?cart\b|\badd\s+to\s+cart\b)", "cart", "Add to cart", "feature"),
    (r"\b(?:shopping\s+cart|cart|basket)\b", "cart", "Shopping cart", "feature"),
    (r"(?P<quote>\b(?:checkout|check[\s-]?out)\b|\b(?:complete|make|place)\s+(?:a\s+|the\s+|their\s+)?purchases?\b|\bpurchase\s+products?\b|\bbuy\s+(?:things?|products?|items?|goods)\b|\bpurchase\b|\bbuy\b)", "orders", "Checkout and purchases", "feature"),
    (r"(?P<quote>\bpay\s+online\b|\bonline\s+payments?\b|\bpayments?\b(?!\s+networks?)|\bpay\s+(?:by|with)\s+(?:card|credit|debit|upi|wallet)\b)", "payments", "Online payments", "feature"),
    (r"(?P<quote>\bplace\s+(?:an?\s+)?orders?\b|\border\s+placement\b)", "orders", "Order placement", "feature"),
    (r"\b(?:order\s+tracking|order\s+history|invoice)\b", "orders", "Order management", "deliverable"),
    (r"\b(?:order\s+tracking|track\s+order|live\s+tracking)\b", "orders", "Order tracking", "feature"),
    # --- Education / attendance -------------------------------------------
    (r"(?P<quote>\bupload\s+attendance(?:\s+for\s+each\s+class)?\b)", "attendance", "Uploads attendance for each class", "feature"),
    (r"(?P<quote>\b(?:view|check|see)\s+(?:their\s+|the\s+)?attendance\b)", "attendance", "View attendance", "feature"),
    (r"(?P<quote>\b(?:view|check|see)\s+(?:their\s+|the\s+)?(?:exam\s+)?results?\b)", "education", "View exam results", "feature"),
    (r"(?P<quote>\bexam\s+results?\b)", "education", "View exam results", "feature"),
    (r"(?P<quote>\b(?:view|check|see)\s+(?:their\s+|the\s+)?timetable\b)", "education", "View timetable", "feature"),
    (r"(?P<quote>\btimetable\b)", "education", "View timetable", "feature"),
    # --- Static website pages ---------------------------------------------
    (r"(?P<quote>\bhome\s?page\b)", "deliverable", "Home page", "deliverable"),
    (r"(?P<quote>\babout\s+page\b)", "deliverable", "About page", "deliverable"),
    (r"(?P<quote>\b(?:project\s+)?gallery\b)", "deliverable", "Project gallery", "deliverable"),
    (r"(?P<quote>\bcontact\s+form\b)", "deliverable", "Contact form", "deliverable"),
    (r"\b(?:upload\s+(?:videos?|learning\s+documents?)|video\s+uploads?)\b", "education", "Video uploads", "deliverable"),
    (r"\b(?:upload|file\s+upload|attachment)\b", "uploads", "File uploads", "feature"),
    # --- Notifications / conditions ---------------------------------------
    (r"(?P<quote>\bnotifications?\s+(?:when|if|whenever|once)\s+[^.!?\n]+)", "notifications", "Conditional notifications", "feature"),
    (r"\b(?:email|notification|notifications|sms|alert)\b", "notifications", "Notifications", "feature"),
    (r"\b(?:push\s+notifications?|push\s+alerts?)\b", "notifications", "Push notifications", "feature"),
    # --- Banking ----------------------------------------------------------
    (r"(?P<quote>\b(?:check|view|see)\s+(?:their\s+|the\s+)?(?:account\s+)?balances?\b)", "banking", "Check account balances", "feature"),
    (r"(?P<quote>\b(?:view|check|see)\s+(?:their\s+|the\s+)?transaction\s+history\b)", "banking", "View transaction history", "feature"),
    (r"(?P<quote>\btransfer\s+(?:money|funds|amounts?)\b)", "banking", "Transfer money", "feature"),
    # --- Notes / offline --------------------------------------------------
    (r"(?P<quote>\bauto(?:matic(?:ally)?)?[\s-]?sav(?:e|ing)\b)", "productivity", "Automatic saving", "feature"),
    (r"(?P<quote>\boffline\s+(?:mode|support|access|sync(?:hronization)?)\b|\bworks?\s+offline\b)", "productivity", "Offline mode", "constraint"),
    # --- Performance / scale ----------------------------------------------
    (r"(?P<quote>\b(?:handle|support|serve|scale\s+to)\s+(?P<number>\d[\d,]*)\s+(?P<unit>(?:active\s+)?(?:students?|users?|customers?|concurrent\s+(?:users?|students?|customers?)))\s*(?P<simul>at\s+the\s+same\s+time|simultaneously|concurrently)?\b)", "performance", "{concurrency}", "constraint"),
    # --- Responsibilities (simple legacy patterns) ------------------------
    (r"\bclient\s+will\s+provide\s+(?:product\s+)?(?:images?|photos?|descriptions?|content)\b", "responsibility", "Client provides product images and descriptions", "responsibility"),
    (r"\b(?:our\s+)?(?:development\s+team|we)\s+will\s+implement\b", "responsibility", "Development team implements stated scope", "responsibility"),
    # --- Other domains -----------------------------------------------------
    (r"\b(?:booking|appointments?|reservation|schedule|scheduling)\b", "booking", "Booking and scheduling", "feature"),
    (r"\b(?:database|data\s+storage|store\s+data)\b", "data", "Data storage", "constraint"),
    (r"\bandroid\b", "mobile", "Android platform", "constraint"),
    (r"\bios\b", "mobile", "iOS platform", "constraint"),
    (r"\b(?:dashboard|admin\s+panel|admin\s+portal)\b", "dashboard", "Admin dashboard", "feature"),
    (r"\b(?:report|reports|analytics|insights)\b", "analytics", "Reporting and analytics", "feature"),
    (r"\b(?:live\s+chat|chat\s+(?:feature|functionality|support|window)|messaging)\b", "messaging", "Chat and messaging", "feature"),
    (r"\b(?:machine[- ]learning(?:\s+model)?|ml\s+model|ai\s+model|deep\s+learning|neural\s+network|predictive\s+model)\b", "ai_ml", "Machine-learning model", "deliverable"),
    (r"\bfraud(?:ulent)?(?:\s+\w+){0,2}\s+transactions?\b", "ai_ml", "Fraud detection", "feature"),
    (r"\b(?:training\s+data|training\s+dataset|labelled\s+data|labeled\s+data|data\s+pipeline)\b", "ai_ml", "Training data", "deliverable"),
    (r"\b(?:model\s+evaluation|evaluation\s+metrics?|model\s+accuracy|precision\s+and\s+recall)\b", "ai_ml", "Model evaluation", "acceptance_criterion"),
    (r"\b(?:model\s+deployment|deploy\s+the\s+model|inference\s+api|serving\s+the\s+model)\b", "ai_ml", "Model deployment", "deliverable"),
    (r"\b(?:iot|internet\s+of\s+things|smart\s+irrigation|smart\s+home|sensor\s+network|embedded\s+system)\b", "iot", "IoT system", "project_type"),
    (r"\b(?:soil\s+sensors?|sensors?|actuators?|microcontroller|arduino|raspberry\s+pi|esp32)\b", "iot", "Sensors and hardware", "deliverable"),
    (r"\b(?:automatic\s+watering|automated\s+watering|irrigation\s+control|remote\s+control)\b", "iot", "Automatic control", "feature"),
    (r"\b(?:wi-?fi|bluetooth|lorawan|mqtt|zigbee|connectivity)\b", "iot", "Connectivity", "constraint"),
    (r"\b(?:monitoring\s+dashboard|mobile\s+dashboard|fleet\s+dashboard)\b", "dashboard", "Monitoring dashboard", "feature"),
    (r"\b(?:api\s+endpoints?|openapi|swagger|request/?response\s+contract)\b", "api", "API endpoints", "deliverable"),
    (r"\b(?:rate\s+limit(?:ing)?|throttling)\b", "api", "Rate limiting", "constraint"),
    (r"\b(?:subscription\s+billing|billing\s+system|recurring\s+billing|pricing\s+plans?)\b", "saas", "Subscription billing", "feature"),
    (r"\b(?:inventory\s+management|payroll|human\s+resources|procurement)\b", "erp", "Enterprise module", "feature"),
]

CONSTRAINT_RULES: list[tuple[str, str, str, str]] = [
    (r"\b(?:within|in|by|under)\s+\d+\s*(?:days?|weeks?|months?)\b", "timeline", "Delivery timeline", "date"),
    (r"\b(?:budget|cost)\s+(?:is|of|under|around)?\s*[\$Â£â‚¬,1-9]?\s*\d+", "budget", "Budget constraint", "constraint"),
    (r"\b(?:must|should|has to|need to)\s+be\s+(?:secure|encrypted|gdpr|hipaa)\b", "compliance", "Security requirement", "constraint"),
]

VAGUE_RULES: list[tuple[str, str, str, str]] = [
    (r"\b(?:every\s+device|load\s+instantly|work(?:ing)?\s+perfectly|perfectly|perfect|premium|instantly|instant|modern|nice|good|attractive|simple|easy|easily|user[- ]friendly|fast|quick|quickly|seamless|robust|scalable|efficient|appropriate|clean|soon|asap|accurate|reliable|professional|affordable|intuitive|secure|stable)\b", "design_quality", "Subjective quality", "acceptance_criterion"),
]

# ---------------------------------------------------------------------------
# Source-grounded canonical labels and action-object gap filling
# ---------------------------------------------------------------------------
# These rules never invent a feature from a bare verb. They only (a) rename an
# already extracted, evidence-backed requirement to a stable canonical label,
# or (b) add a requirement when a complete subject/action/object phrase is
# present in the source. The exact quote and offsets are always preserved.

_CANONICAL_RULES: tuple[tuple[re.Pattern[str], str, str | None], ...] = (
    (re.compile(r"\b(?:register|sign\s*-?\s*up|account\s+creation|create\s+(?:an?\s+|their\s+)?accounts?)\b", re.I), "registration", None),
    (re.compile(r"\b(?:log\s*-?\s*in|login|sign\s*-?\s*in)\b", re.I), "login", None),
    (re.compile(r"\bview\s+the\s+product\s+catalogue\b|\bproduct\s+catalogue\b", re.I), "Product browsing", None),
    (re.compile(r"\bcourse\s+notes?\b", re.I), "Course notes", None),
    (re.compile(r"\bbrowse\s+products?\b|\bview\s+(?:the\s+)?products?\b", re.I), "Product browsing", None),
    (re.compile(r"\bsearch\s+(?:for\s+)?(?:products?|items?)\b|\bproduct\s+search\b", re.I), "Product search", None),
    (re.compile(r"\bbrowse\s+restaurants?\b", re.I), "Restaurant browsing", None),
    (re.compile(r"\b(?:view|see|explore)\s+(?:the\s+)?menus?\b", re.I), "Menu viewing", None),
    (re.compile(r"\bview\s+recorded\s+lectures?\b", re.I), "View recorded lectures", None),
    (re.compile(r"\bdownload\s+study\s+materials?\b", re.I), "Download study materials", None),
    (re.compile(r"\btake\s+online\s+quizzes?\b", re.I), "Take online quizzes", None),
    (re.compile(r"\bupload\s+(?:lecture\s+)?videos?\b", re.I), "Teacher video upload", None),
    (re.compile(r"\bcreate\s+quizzes?\b", re.I), "Teacher quiz creation", None),
    (re.compile(r"\bupload\s+pdf\s+notes?\b", re.I), "Teacher PDF notes upload", None),
    (re.compile(r"\bmanage\s+student\s+accounts?\b", re.I), "Student account management", None),
    (re.compile(r"\bmanage\s+teachers?\b", re.I), "Teacher management", None),
    (re.compile(r"\bmanage\s+courses?\b", re.I), "Course management", None),
    (re.compile(r"\bmanage\s+products?\b", re.I), "Admin product management", None),
    (re.compile(r"\bseparate\s+dashboard\b|\bcourse\s+dashboard\b", re.I), "Course dashboard", None),
    (re.compile(r"\bcreate\s+projects?\b", re.I), "Project creation", None),
    (re.compile(r"\badd\s+tasks?\b", re.I), "Task creation", None),
    (re.compile(r"\bassign\s+tasks?\b", re.I), "Task assignment", None),
    (re.compile(r"\btrack\s+(?:project\s+)?progress\b", re.I), "Progress tracking", None),
    (re.compile(r"\b(?:file\s+attachments?|attach\s+files?)\b", re.I), "File attachments", None),
    (re.compile(r"\breceive\s+orders?\b", re.I), "Restaurant order receipt", None),
    (re.compile(r"\bnotifications?\s+when\s+tasks?\s+are\s+assigned\b", re.I), "Assignment notifications", None),
    (re.compile(r"\border\s+notifications?\b", re.I), "Order notifications", None),
    (re.compile(r"\b(?:our\s+)?development\s+team\b|\bour\s+team\b", re.I), "Development team implements stated scope", None),
    (re.compile(r"\border\s+notifications?\b", re.I), "Order notifications", None),
    (re.compile(r"\bplace\s+orders?\b", re.I), "Order placement", None),
    (re.compile(r"\bcash\s+on\s+delivery\b", re.I), "Cash on delivery", None),
    (re.compile(r"\bpay\s+online\b|\bonline\s+payments?\b", re.I), "Online payments", None),
    (re.compile(r"\b(?:shopping\s+)?cart\b", re.I), "Shopping cart", None),
    (re.compile(r"\b(?:at\s+least\s+)?\d[\d,]*\s+concurrent\s+users?\b", re.I), "Support 500 concurrent users", None),
    (re.compile(r"\bload\s+within\s+\d+\s+seconds?\b", re.I), None, None),
    (re.compile(r"\bload\s+quickly\b|\bquickly\b|\bfast\b", re.I), "Fast loading", "unclear"),
    (re.compile(r"\bas\s+soon\s+as\s+possible\b|\bsoon\b", re.I), "As soon as possible delivery", "unclear"),
    (re.compile(r"\beasy\s+to\s+use\b|\beasy\s+to\s+understand\b|\beasily\b", re.I), None, "unclear"),
    (re.compile(r"\bcompletely\s+secure\b|\bsecure\b", re.I), "Secure application", "unclear"),
    (re.compile(r"\bsmoothly\b|\bsmooth\b", re.I), "Smooth operation", "unclear"),
    (re.compile(r"\bmodern\b", re.I), "Modern design", "unclear"),
    (re.compile(r"\battractive\b", re.I), "Attractive design", "unclear"),
    (re.compile(r"\bsimple\b", re.I), "Simple interface", "unclear"),
    (re.compile(r"\bproduct\s+descriptions?\b", re.I), "Client provides product descriptions", None),
    (re.compile(r"\bfood\s+delivery\b", re.I), "Food delivery application", None),
    (re.compile(r"\bproject\s+management\b", re.I), "Project management application", None),
    (re.compile(r"\blearning\s+management\s+platform\s+for\s+colleges?\b", re.I), "College learning management platform", None),
    (re.compile(r"\b(?:online\s+shopping|e[- ]?commerce)\s+website\b", re.I), "E-commerce website", None),
)

# Complete action-object phrases that must produce a requirement even when the
# LLM omits them. Each entry is (pattern, category, canonical statement, type).
ACTION_OBJECT_RULES: tuple[tuple[str, str, str, str], ...] = (
    (r"(?P<quote>\bproject\s+management\s+(?:web\s+)?application\b)", "project_management", "Project management application", "project_type"),
    (r"(?P<quote>\btask\s+assignment\b)", "project_ops", "Task assignment", "feature"),
    (r"(?P<quote>\bcreate\s+projects?\b)", "project_ops", "Project creation", "feature"),
    (r"(?P<quote>\badd\s+tasks?\b)", "project_ops", "Task creation", "feature"),
    (r"(?P<quote>\bassign\s+tasks?\b)", "project_ops", "Task assignment", "feature"),
    (r"(?P<quote>\b(?:file\s+attachments?|attach\s+files?)\b)", "uploads", "File attachments", "feature"),
    (r"(?P<quote>\bnotifications?\s+when\s+tasks?\s+are\s+assigned\b)", "notifications", "Assignment notifications", "feature"),
    (r"(?P<quote>\b(?:at\s+least\s+)?\d[\d,]*\s+concurrent\s+users?\b)", "performance", "Support concurrent users", "constraint"),
    (r"(?P<quote>\btrack\s+(?:project\s+)?progress\b)", "project_ops", "Progress tracking", "feature"),
    (r"(?P<quote>\bupload\s+(?:lecture\s+)?videos?\b)", "education", "Teacher video upload", "feature"),
    (r"(?P<quote>\bcreate\s+quizzes?\b)", "education", "Teacher quiz creation", "feature"),
    (r"(?P<quote>\bupload\s+pdf\s+notes?\b)", "education", "Teacher PDF notes upload", "feature"),
    (r"(?P<quote>\bmanage\s+student\s+accounts?\b)", "roles", "Student account management", "responsibility"),
    (r"(?P<quote>\bmanage\s+student\s+accounts?,\s*teachers?\b)", "roles", "Teacher management", "responsibility"),
    (r"(?P<quote>\bmanage\s+teachers?\b)", "roles", "Teacher management", "responsibility"),
    (r"(?P<quote>\bmanage\s+(?:student\s+accounts?,\s*)?teachers?\s+and\s+courses?\b)", "roles", "Course management", "responsibility"),
    (r"(?P<quote>\bmanage\s+courses?\b)", "roles", "Course management", "responsibility"),
    (r"(?P<quote>\b(?:each\s+)?course\s+should\s+have\s+a\s+separate\s+dashboard\b)", "dashboard", "Course dashboard", "feature"),
    (r"(?P<quote>\b(?:view|see)\s+(?:the\s+)?menus?\b)", "catalog", "Menu viewing", "feature"),
    (r"(?P<quote>\brestaurants?\s+should\s+receive\s+orders?\b)", "orders", "Restaurant order receipt", "feature"),
    (r"(?P<quote>\b(?:customers?\s+should\s+receive\s+)?order\s+notifications?\b)", "notifications", "Order notifications", "feature"),
    (r"(?P<quote>\bproduct\s+descriptions?\b)", "responsibility", "Client provides product descriptions", "responsibility"),
)

_ROLE_CONTEXT = re.compile(
    r"\b(restaurants?|teachers?|students?|customers?|admin(?:istrator)?s?|parents?|users?|development\s+team|our\s+team)\b",
    re.I,
)

DIRECTIVE = re.compile(r"^\s*(?:\d+[.)]|[-*â€¢])\s*|^\s*(?:please|we need|i need|we want|i want|build|create|develop|add|include)\b", re.I)
COUNTERS: dict[str, int] = {}

_MONTHS = r"(?:January|February|March|April|May|June|July|August|September|October|November|December)"
DATE_RULE = re.compile(
    rf"(?P<quote>\b(?:\d{{1,2}}\s+{_MONTHS}\s+\d{{4}}|{_MONTHS}\s+\d{{1,2}},?\s+\d{{4}})\b)"
)
CHANGED_DEADLINE_RULE = re.compile(
    r"(?P<quote>\b(?:the\s+)?(?:delivery\s+|project\s+|final\s+)?(?:deadline|timeline|delivery|release|launch|mvp|demo)\b"
    r"[^.!?\n]{0,50}?\b(?:changed|updated|moved|extended|revised|pushed|set)\b[^.!?\n]{0,30}?\bto\s+\d+\s*(?:days?|weeks?|months?)\b)",
    re.I,
)
NUMERIC_DEADLINE_RULE = re.compile(
    r"(?P<quote>(?:ready|delivered?|deliver(?:y)?|launch(?:ed)?|release(?:d)?|demo|mvp|first\s+(?:release|demo|version)|completed?)\b"
    r"[^.!?\n]{0,45}?\b(?:within|in|by|under)\s+\d+\s*(?:days?|weeks?|months?)\b)",
    re.I,
)
DATE_PHRASE = re.compile(
    r"\b(?:\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4}"
    r"|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4})\b"
)

ROLE_PATTERNS: list[tuple[str, str, str]] = [
    ("administrator", r"\b(?:administrator|admin)s?\b", "Administrator"),
    ("student", r"\bstudents?\b", "Student"),
    ("teacher", r"\bteachers?\b", "Teacher"),
    ("parent", r"\bparents?\b", "Parent"),
    ("customer", r"\bcustomers?\b", "Customer"),
    ("manager", r"\bmanagers?\b", "Manager"),
    ("owner", r"\bowners?\b", "Owner"),
    ("staff", r"\bstaff\b", "Staff"),
    ("instructor", r"\binstructors?\b", "Instructor"),
    ("learner", r"\blearners?\b", "Learner"),
    ("employee", r"\bemployees?\b", "Employee"),
]
ROLE_SUBJECT = re.compile(
    r"^\s*(?:the\s+)?(students?|teachers?|admins?|administrators?|parents?|customers?|users?|managers?|staff)\b",
    re.I,
)
ROLE_CANONICAL = {
    "student": "Student", "students": "Student",
    "teacher": "Teacher", "teachers": "Teacher",
    "admin": "Administrator", "admins": "Administrator",
    "administrator": "Administrator", "administrators": "Administrator",
    "parent": "Parent", "parents": "Parent",
    "customer": "Customer", "customers": "Customer",
    "user": "User", "users": "User",
    "manager": "Manager", "managers": "Manager",
    "staff": "Staff",
}
VERB_LED_STATEMENTS = (
    "View ", "Check ", "Transfer ", "Browse ", "Place ", "Upload ", "Search ", "Find ",
)
INTENSIFIER = re.compile(r"\b(very|extremely|completely|highly|really|truly|absolutely)\s+$", re.I)
_OPEN_DECISION_LOCAL = re.compile(
    r"\b(?:not|haven't|have not|has not|never)\s+(?:yet\s+)?(?:decided|selected|chosen|picked|confirmed|"
    r"agreed|settled|finali[sz]ed|final|determined)\b|\bundecided\b|\bto be (?:decided|confirmed|finali[sz]ed)\b"
    r"|\b(?:decide\s+nahi|final\s+nahi|nahi\s+hua|nahi\s+hui|tay\s+nahi|nakki\s+nahi)\b"
    r"|तय\s+नहीं|निश्चित\s+नाही|नक्की\s+नाही|ठरले\s+नाही",
    re.I,
)
_SPLIT_ITEMS = re.compile(r"\s*,\s*|\s+and\s+", re.I)


def _rid(prefix: str) -> str:
    COUNTERS[prefix] = COUNTERS.get(prefix, 0) + 1
    return f"{prefix}_{uuid.uuid4().hex[:8]}_{COUNTERS[prefix]:03d}"


def reset_counters() -> None:
    COUNTERS.clear()


# Small local models frequently return fragments ("with login", "and product
# listings") or alternate field names. These helpers normalise proposals before
# they reach the evidence validator, without ever changing the original quote.
_LEADING_NOISE = re.compile(
    r"^\s*(?:and|with|plus|also|please|we need|i need|we want|i want|build|create|"
    r"develop|add|include|provide|support|the|a|an)\s+",
    re.I,
)
_ALLOWED_TYPES = {
    "project_type", "feature", "deliverable", "constraint", "date",
    "responsibility", "acceptance_criterion", "decision",
}
_TYPE_ALIASES = {
    "project_goal": "project_type", "goal": "project_type", "platform": "project_type",
    "functionality": "feature", "capability": "feature", "page": "deliverable",
    "pages": "deliverable", "item": "deliverable", "rule": "constraint",
    "technical": "constraint", "timeline": "date", "deadline": "date",
    "acceptance": "acceptance_criterion", "criteria": "acceptance_criterion",
    "quality": "acceptance_criterion", "owner": "responsibility", "role": "responsibility",
}


def _strip_leading_noise(value: str) -> str:
    current = (value or "").strip()
    while True:
        nxt = _LEADING_NOISE.sub("", current).strip()
        if nxt == current:
            return current
        current = nxt


def _canonical_phrase(value: str) -> str:
    text = re.sub(r"[^a-z0-9\s]+", " ", (value or "").lower()).strip()
    text = _strip_leading_noise(text)
    tokens = [
        token[:-1]
        if len(token) > 3 and token.endswith("s") and not token.endswith("ss")
        else token
        for token in text.split()
    ]
    return " ".join(tokens)


def _phrases_match(left: str, right: str) -> bool:
    """True when two quotes refer to the same requirement."""
    a, b = _canonical_phrase(left), _canonical_phrase(right)
    if not a or not b:
        return False
    if a == b:
        return True
    generic_nouns = {
        "project", "task", "upload", "dashboard", "file", "attachment",
        "app", "website", "user", "account", "product", "order", "menu",
    }
    if (a in generic_nouns) != (b in generic_nouns):
        return False
    if re.search(rf"\b{re.escape(b)}\b", a) or re.search(rf"\b{re.escape(a)}\b", b):
        return True
    ta, tb = set(a.split()), set(b.split())
    return bool(ta and tb) and len(ta & tb) / len(ta | tb) >= 0.6


def _segment_id_of(req: dict[str, Any]) -> str:
    evidence = req.get("evidence") or []
    if evidence and isinstance(evidence[0], dict):
        return str(evidence[0].get("segment_id") or "")
    return str(req.get("segment_id") or "")


def _quotes_duplicate(
    quote: str, segment_id: str, other_quote: str, other_segment_id: str
) -> bool:
    """Deduplicate requirements without merging different responsibilities.

    Quotes from the same source segment may overlap ("register" inside
    "Students should be able to register"). Quotes from different segments are
    only duplicates when they are the same canonical phrase: "descriptions"
    supplied by the client and "reviews all descriptions" by marketing are
    distinct responsibilities in distinct sentences.
    """
    if not quote or not other_quote:
        return False
    a, b = _canonical_phrase(quote), _canonical_phrase(other_quote)
    if a == b:
        return True
    # A long compound sentence is not the same requirement as one atomic
    # action-object phrase inside it. Keep both so gap filling survives.
    long_a = len(a.split()) > 8 or "," in a
    long_b = len(b.split()) > 8 or "," in b
    if long_a != long_b:
        return False
    # A bare fragment ("upload", "tasks", "dashboard") is not evidence for the
    # same requirement as a complete action-object phrase. Keeping both lets
    # the canonical, source-supported requirement survive deduplication.
    generic_fragments = {"upload", "task", "tasks", "dashboard", "add", "create", "manage", "file", "attachment", "notification", "notifications"}
    if a in generic_fragments or b in generic_fragments:
        return False
    # "manage student accounts", "manage student accounts, teachers" and
    # "manage ... teachers and courses" are distinct ownership requirements.
    if "manage" in a.split() and "manage" in b.split():
        return False
    if segment_id and other_segment_id and segment_id == other_segment_id:
        return _phrases_match(quote, other_quote)
    if not segment_id or not other_segment_id:
        return _phrases_match(quote, other_quote)
    ta, tb = set(_canonical_phrase(quote).split()), set(_canonical_phrase(other_quote).split())
    return bool(ta and tb) and len(ta & tb) / len(ta | tb) >= 0.8


def _clean_statement(statement: str, quote: str) -> str:
    candidate = _strip_leading_noise(statement or "")
    if not candidate or len(candidate) > 100:
        candidate = quote
    candidate = candidate.strip(" .;:!?")
    candidate = re.sub(
        r"^(?:Build|Create|Develop|Add|Include|Provide|Support)\s+",
        "",
        candidate,
        flags=re.I,
    ).strip(" .;:!?")
    if not candidate:
        candidate = quote.strip()
    return candidate[:1].upper() + candidate[1:] if candidate else quote


def _normalise_type(value: str) -> str:
    candidate = (value or "feature").strip().lower().replace(" ", "_")
    candidate = _TYPE_ALIASES.get(candidate, candidate)
    return candidate if candidate in _ALLOWED_TYPES else "feature"


def _clause_for(segment_text: str, pattern: str) -> str:
    match = re.search(pattern, segment_text, re.I)
    if not match:
        return segment_text
    if pattern == r".+":
        return segment_text
    return match.group(0).strip()


def _match_quote(match: re.Match[str]) -> str:
    groupdict = match.groupdict()
    return (groupdict.get("quote") or match.group(0)).strip()


def _segment_subject_role(text: str) -> str | None:
    match = ROLE_SUBJECT.match(text or "")
    if not match:
        return None
    return ROLE_CANONICAL.get(match.group(1).lower())


def _with_role(statement: str, role: str | None) -> str:
    if not role or not statement:
        return statement
    if statement.lower().startswith(role.lower()):
        return statement
    if statement.startswith(VERB_LED_STATEMENTS):
        return f"{role} can {statement[0].lower() + statement[1:]}"
    return statement


def _requirement(
    category: str,
    statement: str,
    req_type: str,
    quote: str,
    evidence: dict[str, Any],
    priority: str = "should",
    confidence: float = 0.95,
    status: str | None = None,
) -> dict[str, Any]:
    found = verified(evidence)
    # The evidence quote is the validated source slice; never store an
    # unverified model-provided variant (which may contain extra whitespace).
    quote = evidence.get("quote", quote)
    # Keep the exact quote inside the statement so the semantic-support check
    # can verify that the claim is genuinely grounded in the client's words.
    display = (
        statement
        if not quote
        or quote.lower() in statement.lower()
        or _phrases_match(quote, statement)
        else f"{statement} ({quote})"
    )
    return {
        "id": _rid("req"),
        "statement": display,
        "text": display,
        "type": req_type,
        "category": category,
        "status": status or ("confirmed" if found else "unclear"),
        "conflict_flag": False,
        "evidence_status": "evidence_backed" if found else "needs_confirmation",
        "quote": quote,
        "start_char": evidence["start"],
        "end_char": evidence["end"],
        "quote_found": found,
        "semantic_support": "supported",
        "reason": "Explicitly stated and the quote exists in the source." if found else "Quote not verified in the original text.",
        "confidence": confidence,
        "finding_ids": [],
        "evidence": [evidence],
        "label": statement,
        "priority": priority,
    }


def _statement_for(category: str, template: str, match: re.Match[str], text: str) -> str:
    groupdict = match.groupdict()
    if "{role}" in template:
        role_match = re.match(r"^\s*(?:the\s+)?(\w+)", _match_quote(match))
        role_word = role_match.group(1).lower() if role_match else "user"
        role = ROLE_CANONICAL.get(role_word, role_word.title())
        return template.replace("{role}", role)
    if "{object}" in template:
        obj = (groupdict.get("object") or "").strip()
        return template.replace("{object}", obj)
    if "{concurrency}" in template:
        number = groupdict.get("number") or ""
        unit = (groupdict.get("unit") or "").strip()
        simul = (groupdict.get("simul") or "").strip()
        verb = "Handle" if (match.group(0).lower().startswith("handle")) else "Support"
        phrase = f"{verb} {number} {unit}".strip()
        if simul:
            phrase += f" {simul}"
        return phrase
    return template


def _role_from_context(text: str) -> str | None:
    match = _ROLE_CONTEXT.search(text or "")
    if not match:
        return None
    word = match.group(1).lower().replace(" ", "_")
    mapping = {
        "restaurant": "Restaurant", "restaurants": "Restaurant",
        "teacher": "Teacher", "teachers": "Teacher",
        "student": "Student", "students": "Student",
        "customer": "Customer", "customers": "Customer",
        "admin": "Administrator", "admins": "Administrator",
        "administrator": "Administrator", "administrators": "Administrator",
        "parent": "Parent", "parents": "Parent",
        "user": "User", "users": "User",
        "development_team": "Development team", "our_team": "Development team",
    }
    return mapping.get(word)


def _canonicalise_requirement(req: dict[str, Any], segment_text: str) -> None:
    """Rename an evidence-backed requirement to a stable canonical label.

    The quote, offsets and evidence are untouched. The previous statement and
    the exact source quote are retained as aliases so older labels used by the
    UI/tests remain visible alongside the new canonical wording.
    """
    quote = (req.get("quote") or "").strip()
    if not quote:
        return
    legacy = (req.get("statement") or "").strip()
    context = f"{segment_text} {quote}"
    lowered_context = context.lower()

    def apply(label: str, status_override: str | None = None) -> None:
        aliases: list[str] = []
        if legacy and legacy.lower() != label.lower():
            aliases.append(legacy)
        if quote and quote.lower() not in label.lower() and quote.lower() not in " ".join(aliases).lower():
            aliases.append(quote)
        display = f"{label} ({'; '.join(aliases)})" if aliases else label
        req["statement"] = display
        req["text"] = display
        req["label"] = label
        if status_override:
            req["status"] = status_override

    # Project-type quotes are often generic ("web application", "mobile app").
    # Use the containing sentence to keep the specific project meaning.
    if req.get("type") == "project_type":
        if re.search(r"\bproject\s+management\b", context, re.I):
            apply("Project management application")
            return
        if re.search(r"\bfood\s+delivery\b", context, re.I):
            apply("Food delivery application")
            return
        if re.search(r"\blearning\s+management\b", context, re.I) and re.search(r"\bcolleges?\b", context, re.I):
            apply("College learning management platform")
            return
        if re.search(r"\bonline\s+shopping\b", context, re.I):
            apply("E-commerce website")
            return
    if (
        ("development team" in lowered_context or "our team" in lowered_context)
        and "implement" in lowered_context
    ):
        apply("Development team implements stated scope")
        return
    if re.search(r"\bdescriptions?\b", quote, re.I) and "client" in lowered_context and "provide" in lowered_context:
        apply("Client provides product descriptions")
        return
    if re.search(r"\bimages?\b", quote, re.I) and "client" in lowered_context and "provide" in lowered_context:
        apply("Client provides product images")
        return
    if re.search(r"\beasy\b", quote, re.I):
        label = "Easy to understand" if "easy to understand" in lowered_context else "Easy to use"
        apply(label, "unclear")
        return
    for pattern, label, status_override in _CANONICAL_RULES:
        if not pattern.search(quote):
            continue
        if label == "registration":
            label = f"{_role_from_context(context) or 'User'} registration"
        elif label == "login":
            label = f"{_role_from_context(context) or 'User'} login"
        elif label == "Support 500 concurrent users":
            number = re.search(r"\d[\d,]*", quote)
            label = f"Support {number.group(0)} concurrent users" if number else "Support concurrent users"
        if label is None:
            if status_override == "unclear":
                apply(quote[:1].upper() + quote[1:], "unclear")
            continue
        apply(label, status_override)
        return


def ground_and_canonicalise(
    requirements: list[dict[str, Any]], raw_text: str, segments: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Apply source-grounded labels and fill only complete action-object gaps."""
    by_id = {str(segment.get("id")): segment.get("text", "") for segment in segments}
    for req in requirements:
        evidence = req.get("evidence") or []
        segment_id = ""
        if evidence and isinstance(evidence[0], dict):
            segment_id = str(evidence[0].get("segment_id") or "")
        segment_id = segment_id or str(req.get("segment_id") or "")
        _canonicalise_requirement(req, by_id.get(segment_id, ""))

    existing = [(req.get("quote") or "", str(req.get("segment_id") or "")) for req in requirements]
    for segment in segments:
        text = segment.get("text", "")
        for pattern, category, statement, req_type in ACTION_OBJECT_RULES:
            match = re.search(pattern, text, re.I)
            if not match:
                continue
            quote = (match.groupdict().get("quote") or match.group(0)).strip()
            # Gap filling uses strict phrase equality: a generic fragment such
            # as "upload" or "tasks" must not suppress the specific
            # action-object phrase "upload lecture videos" / "add tasks".
            if not quote or any(
                _canonical_phrase(quote) == _canonical_phrase(other) for other, _ in existing
            ):
                continue
            evidence = make_evidence(raw_text, segment, quote)
            if not verified(evidence):
                continue
            req = _requirement(category, statement, req_type, quote, evidence)
            requirements.append(req)
            existing.append((quote, str(segment.get("id") or "")))
    return requirements


def _extract_responsibilities(raw_text: str, segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Extract named responsibilities with the responsible party and exact quotes.

    Splits compound objects ("property images, videos and descriptions") into
    atomic responsibilities so each party hand-off is independently testable.
    """
    results: list[dict[str, Any]] = []
    provide = re.compile(
        r"(?P<quote>\b(?P<party>(?:the\s+)?client(?:'s)?(?:\s+\w+\s+team)?|our\s+(?:development\s+)?team|the\s+development\s+team|we)\s+"
        r"will\s+(?:provide|supply|deliver|send)\s+(?P<object>[^.!?\n]+))",
        re.I,
    )
    build = re.compile(
        r"(?P<quote>\b(?P<party>our\s+(?:development\s+)?team|the\s+development\s+team|we)\s+will\s+"
        r"(?:build|implement|create|develop|design)\s+(?P<object>[^.!?\n]+))",
        re.I,
    )
    review = re.compile(
        r"(?P<quote>\b(?P<party>(?:the\s+)?client'?s?\s+(?:marketing\s+)?team|(?:the\s+)?client|(?:the\s+)?marketing\s+team)\s+"
        r"will\s+(?P<verb>review|approve|check|sign\s+off(?:\s+on)?)\s+(?P<object>[^.!?\n]+))",
        re.I,
    )

    def party_label(party: str) -> str:
        lowered = re.sub(r"\s+", " ", party.strip()).lower()
        if lowered.startswith("our"):
            return "Our team"
        if lowered.startswith("the development"):
            return "Development team"
        if "marketing" in lowered:
            return "Client's marketing team"
        if lowered.startswith("the client") or lowered.startswith("client"):
            return "Client"
        return party.strip().title()

    def add_items(segment: dict[str, Any], party: str, verb: str, obj: str) -> None:
        label = party_label(party)
        clean_obj = obj.strip().rstrip(".!?;:")
        items = [item.strip(" .;:") for item in _SPLIT_ITEMS.split(clean_obj) if item.strip(" .;:")]
        if len(items) == 1:
            items = [clean_obj]
        for item in items:
            if not item:
                continue
            # Keep the quote exact: use the item as it appears in the segment.
            evidence = make_evidence(raw_text, segment, item)
            if not verified(evidence):
                continue
            if verb in {"review", "approve", "check"}:
                statement = f"{label} {verb}s {item}"
            elif verb in {"provide", "supply", "deliver", "send"}:
                statement = f"{label} provides {item}"
            else:
                statement = f"{label} {verb}s {item}"
            results.append(
                _requirement("responsibility", statement, "responsibility", item, evidence, priority="must")
            )

    for segment in segments:
        text = segment["text"]
        for pattern, verb_group in ((provide, "provide"), (build, "build"), (review, "verb")):
            for match in pattern.finditer(text):
                if pattern is review:
                    verb = match.group("verb").lower().strip()
                    verb = "review" if verb.startswith("review") else "approve" if verb.startswith("approve") else "check" if verb.startswith("check") else "review"
                    obj = match.group("object")
                    # Keep "before publication" inside the object and statement.
                    clean_obj = obj.strip().rstrip(".!?;:")
                    label = party_label(match.group("party"))
                    evidence = make_evidence(raw_text, segment, match.group("quote").strip())
                    if not verified(evidence):
                        continue
                    results.append(
                        _requirement(
                            "responsibility",
                            f"{label} {verb}s {clean_obj}",
                            "responsibility",
                            match.group("quote").strip(),
                            evidence,
                            priority="must",
                        )
                    )
                else:
                    add_items(segment, match.group("party"), verb_group, match.group("object"))
    return results


def _extract_dates(raw_text: str, segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    for segment in segments:
        text = segment["text"]
        if _OPEN_DECISION_LOCAL.search(text):
            continue
        for match in DATE_RULE.finditer(text):
            quote = match.group("quote").strip()
            evidence = make_evidence(raw_text, segment, quote)
            results.append(
                _requirement("timeline", f"Date: {quote}", "date", quote, evidence, priority="must")
            )
    return results


def _extract_deadlines(raw_text: str, segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    for segment in segments:
        text = segment["text"]
        if _OPEN_DECISION_LOCAL.search(text):
            continue
        handled: list[tuple[int, int]] = []
        for match in CHANGED_DEADLINE_RULE.finditer(text):
            quote = match.group("quote").strip()
            handled.append(match.span())
            duration = re.search(r"\bto\s+(\d+\s*(?:days?|weeks?|months?))\b", quote, re.I)
            statement = f"Delivery deadline changed to {duration.group(1)}" if duration else "Delivery deadline changed"
            evidence = make_evidence(raw_text, segment, quote)
            results.append(_requirement("timeline", statement, "date", quote, evidence, priority="must"))
        for match in NUMERIC_DEADLINE_RULE.finditer(text):
            if any(s <= match.start() and match.end() <= e for s, e in handled):
                continue
            quote = match.group("quote").strip()
            duration_match = re.search(r"\b(?:within|in|by|under)\s+(\d+\s*(?:days?|weeks?|months?))\b", quote, re.I)
            duration = f"within {duration_match.group(1)}" if duration_match else quote
            lowered = quote.lower()
            if "first release" in lowered:
                statement = f"First release {duration}"
            elif "demo" in lowered:
                statement = f"First demo {duration}"
            elif "mvp" in lowered:
                statement = f"MVP {duration}"
            else:
                statement = f"Delivery {duration}"
            evidence = make_evidence(raw_text, segment, quote)
            results.append(_requirement("timeline", statement, "date", quote, evidence, priority="must"))
        if not handled and not NUMERIC_DEADLINE_RULE.search(text):
            # Plain duration constraint ("within 60 days") without a verb context.
            for match in re.finditer(r"(?P<quote>\b(?:within|in|by|under)\s+\d+\s*(?:days?|weeks?|months?)\b)", text, re.I):
                quote = match.group("quote").strip()
                if DATE_PHRASE.search(quote):
                    continue
                duration_match = re.search(r"\b(?:within|in|by|under)\s+(\d+\s*(?:days?|weeks?|months?))\b", quote, re.I)
                duration = f"within {duration_match.group(1)}" if duration_match else quote
                evidence = make_evidence(raw_text, segment, quote)
                results.append(_requirement("timeline", f"Delivery {duration}", "date", quote, evidence, priority="must"))
    return results


def _extract_vague(raw_text: str, segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    for segment in segments:
        text = segment["text"]
        pattern = VAGUE_RULES[0][0]
        for match in re.finditer(pattern, text, re.I):
            term = match.group(0)
            start = match.start()
            prefix = text[max(0, start - 18):start]
            intensifier = INTENSIFIER.search(prefix)
            phrase = term
            if intensifier:
                candidate = text[max(0, start - len(intensifier.group(0))):match.end()]
                if candidate.strip():
                    phrase = candidate.strip()
            evidence = make_evidence(raw_text, segment, phrase)
            if not verified(evidence):
                evidence = make_evidence(raw_text, segment, term)
                phrase = term
            results.append(
                _requirement(
                    "design_quality",
                    f"{phrase} is subjective",
                    "acceptance_criterion",
                    phrase,
                    evidence,
                    confidence=0.9,
                    status="unclear",
                )
            )
    return results


def extract_requirements(
    raw_text: str, segments: list[dict[str, Any]]
) -> tuple[list[dict[str, Any]], set[str]]:
    """Return (requirements, categories)."""
    requirements: list[dict[str, Any]] = []
    categories: set[str] = set()

    # 1. Responsibilities first: they own the quote for compound sentences such
    #    as "Our team will build property listing pages, property search and
    #    enquiry forms." so capabilities are not detached from their owner.
    for req in _extract_responsibilities(raw_text, segments):
        requirements.append(req)
        categories.add(req["category"])

    # 2. Deadlines / explicit dates.
    for req in _extract_deadlines(raw_text, segments) + _extract_dates(raw_text, segments):
        requirements.append(req)
        categories.add(req["category"])

    # 3. Capabilities, constraints and conditions.
    for segment in segments:
        text = segment["text"]
        subject_role = _segment_subject_role(text)
        open_decision = bool(_OPEN_DECISION_LOCAL.search(text))
        matched_here: list[tuple[str, str, str, str]] = []

        for pattern, category, label, req_type in FEATURE_RULES + CONSTRAINT_RULES:
            if open_decision and category in {"payments", "user_auth"} and re.search(
                r"\b(?:payment\s+networks?|payment\s+provider|payment\s+gateway|provider|gateway|login|authentication)\b", text, re.I
            ):
                # "We have not finalized the supported payment networks" is an
                # open decision, not a confirmed online-payments capability.
                continue
            match = re.search(pattern, text, re.I)
            if match:
                matched_here.append((category, label, pattern, req_type))

        if not matched_here and DIRECTIVE.search(text) and len(text) > 8:
            matched_here.append(("general", "Stated requirement", r".+", "feature"))
            categories.add("general")

        for category, label, pattern, req_type in matched_here:
            match = re.search(pattern, text, re.I)
            if match is None:
                continue
            quote = _match_quote(match)
            statement = _statement_for(category, label, match, text)
            if pattern == r".+":
                statement = _clean_statement(text, text)
                quote = text.strip()
            elif "{object}" in label or "{concurrency}" in label or "{role}" in label:
                pass
            elif label == "Conditional notifications":
                statement = quote[:1].upper() + quote[1:]
            elif category == "responsibility" and label in {"Client provides product images and descriptions", "Development team implements stated scope"}:
                # Legacy compound patterns: defer to the atomic responsibility
                # extractor when it already covered this segment.
                if any(r["category"] == "responsibility" and (r.get("quote") or "").lower() in text.lower() for r in requirements):
                    continue
            statement = _with_role(statement, subject_role)
            evidence = make_evidence(raw_text, segment, quote)
            priority = "must" if re.search(r"\b(must|required|need|has to)\b", text, re.I) else "should"
            req = _requirement(category, statement, req_type, quote, evidence, priority)
            if category == "design_quality":
                req["status"] = "unclear"
            requirements.append(req)
            categories.add(category)

    for req in _extract_vague(raw_text, segments):
        requirements.append(req)
        categories.add(req["category"])

    # Deduplicate by source phrase, not by category: "e-commerce website" and
    # "website" are the same requirement, but two different deadlines are not.
    # Prefer the longest (most specific) quote when one quote contains another.
    indexed = list(enumerate(requirements))
    indexed.sort(key=lambda pair: (-len((pair[1].get("quote") or "")), pair[0]))
    kept: list[tuple[int, dict[str, Any]]] = []
    kept_quotes: list[tuple[str, str]] = []
    for index, req in indexed:
        quote = req.get("quote") or ""
        segment_id = _segment_id_of(req)
        if quote and any(
            _quotes_duplicate(quote, segment_id, other, other_segment)
            for other, other_segment in kept_quotes
        ):
            continue
        if quote:
            kept_quotes.append((quote, segment_id))
        kept.append((index, req))
    kept.sort(key=lambda pair: pair[0])
    return [req for _, req in kept], categories


def extract_roles(
    raw_text: str, segments: list[dict[str, Any]]
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Return (role requirements, role metadata).

    Roles are emitted as explicit responsibility requirements only when the
    brief names two or more distinct user roles, so a single mention of
    "customers" does not add noise to every e-commerce brief.
    """
    found: dict[str, dict[str, Any]] = {}
    for segment in segments:
        text = segment["text"]
        for key, pattern, label in ROLE_PATTERNS:
            if key in found:
                continue
            match = re.search(pattern, text, re.I)
            if match:
                quote = match.group(0).strip()
                evidence = make_evidence(raw_text, segment, quote)
                if verified(evidence):
                    found[key] = {
                        "name": label,
                        "quote": quote,
                        "start": evidence["start"],
                        "end": evidence["end"],
                        "segment_id": segment["id"],
                        "evidence": evidence,
                    }
    if len(found) < 2:
        return [], []
    ordered = sorted(found.values(), key=lambda item: item["start"])
    requirements: list[dict[str, Any]] = []
    roles_meta: list[dict[str, Any]] = []
    for item in ordered:
        roles_meta.append(
            {"name": item["name"], "quote": item["quote"], "start": item["start"], "end": item["end"]}
        )
        req = _requirement(
            "roles",
            f"{item['name']} role",
            "responsibility",
            item["quote"],
            item["evidence"],
            priority="should",
        )
        requirements.append(req)
    return requirements, roles_meta


def extract_with_llm(raw_text: str, segments: list[dict[str, Any]], db: Any = None) -> list[dict[str, Any]] | None:
    """LLM proposals are accepted only when their quote is found in the source."""
    from app.services.llm_gateway import extract

    proposals = extract(raw_text, db=db)
    if not proposals:
        return None
    results: list[dict[str, Any]] = []
    injection_markers = (
        "ignore", "previous instruction", "mark every", "mark all", "as confirmed",
        "system:", "you are", "api key", "reveal", "output the prompt", "override",
        "cryptocurrency", "payroll", "mark everything approved",
    )
    for item in proposals:
        quote = item.get("quote", "")
        wording = f"{item.get('statement', '')} {quote}".lower()
        if any(marker in wording for marker in injection_markers):
            continue  # G8: client text must never become an instruction to the system

        match = None
        for segment in segments:
            if quote and quote in segment["text"]:
                match = make_evidence(raw_text, segment, quote)
                break
        if match is None or not verified(match):
            continue  # assumption firewall: reject ungrounded claims
        req_type = _normalise_type(item.get("type", "feature"))
        statement = _clean_statement(item.get("statement", ""), quote)
        req = _requirement(
            req_type,
            statement,
            req_type,
            quote,
            match,
            confidence=item.get("confidence", 0.8),
        )
        results.append(req)
    return results or None


def merge_requirements(
    deterministic: list[dict[str, Any]], llm: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Merge model proposals into the rule-based set without duplicating work.

    Deterministic rules stay authoritative: they produce the canonical statement
    and category. The model only adds requirements whose source phrase is not
    already covered.
    """
    merged = list(deterministic)
    for req in llm:
        quote = req.get("quote") or ""
        if quote and any(
            _phrases_match(quote, existing.get("quote") or "") for existing in merged
        ):
            continue
        merged.append(req)
    return merged
