"""Technical interviews: which turns are coding, DSA, SQL, design or framework questions, the
languages, frameworks and levels offered, and the instructions each kind of question gets."""

import re

from app.prompts import load_prompt

LANGUAGES: dict[str, str] = {
    "python": "Python 3",
    "javascript": "JavaScript (Node.js)",
    "typescript": "TypeScript",
    "java": "Java",
    "csharp": "C#",
    "cpp": "C++17",
    "go": "Go",
    "rust": "Rust",
    "sql": "SQL (PostgreSQL)",
    "kotlin": "Kotlin",
    "swift": "Swift",
    "php": "PHP",
    "ruby": "Ruby",
}

# id -> (label, group). The group is only for the picker.
FRAMEWORKS: dict[str, tuple[str, str]] = {
    "react": ("React", "Frontend"),
    "nextjs": ("Next.js", "Frontend"),
    "vue": ("Vue", "Frontend"),
    "angular": ("Angular", "Frontend"),
    "svelte": ("Svelte", "Frontend"),
    "html_css": ("HTML and CSS", "Frontend"),
    "node": ("Node.js and Express", "Backend"),
    "nestjs": ("NestJS", "Backend"),
    "django": ("Django", "Backend"),
    "fastapi": ("FastAPI and Flask", "Backend"),
    "spring": ("Spring Boot", "Backend"),
    "dotnet": (".NET and ASP.NET Core", "Backend"),
    "rails": ("Ruby on Rails", "Backend"),
    "laravel": ("Laravel", "Backend"),
    "graphql": ("GraphQL", "Backend"),
    "react_native": ("React Native", "Mobile"),
    "flutter": ("Flutter", "Mobile"),
    "android": ("Android (Kotlin)", "Mobile"),
    "ios": ("iOS (SwiftUI)", "Mobile"),
    "postgres": ("PostgreSQL", "Data"),
    "mongodb": ("MongoDB", "Data"),
    "redis": ("Redis", "Data"),
    "kafka": ("Kafka", "Data"),
    "spark": ("Spark and data pipelines", "Data"),
    "pandas": ("Pandas and NumPy", "Data"),
    "pytorch": ("PyTorch and ML", "Data"),
    "docker": ("Docker", "DevOps and cloud"),
    "kubernetes": ("Kubernetes", "DevOps and cloud"),
    "aws": ("AWS", "DevOps and cloud"),
    "gcp_azure": ("GCP and Azure", "DevOps and cloud"),
    "terraform": ("Terraform", "DevOps and cloud"),
    "cicd": ("CI/CD", "DevOps and cloud"),
    "testing": ("Testing (Jest, pytest, JUnit)", "Quality"),
}

LEVELS: dict[str, str] = {
    "junior": (
        "Junior (up to about 2 years). Give the clearest correct solution, explain the "
        "fundamentals in plain words, name the obvious complexity, and keep it simple. No "
        "over-engineering and no jargon the candidate could not explain."
    ),
    "mid": (
        "Mid-level (about 3 to 5 years). A clean, idiomatic solution, the trade-off against one "
        "alternative, the edge cases that matter, and how it would be tested."
    ),
    "senior": (
        "Senior (6 or more years). Lead with the decision and its trade-offs. Cover correctness, "
        "complexity, failure modes, testing, readability for the team, and what changes at scale "
        "or in production. Mention the alternative you rejected and why."
    ),
    "staff": (
        "Staff or principal. Frame the problem and the constraints first. Compare approaches by "
        "cost, risk, operability and long-term maintainability, say how you would measure and "
        "roll it out, and what you would delegate or leave out. Still show the core code."
    ),
}

CATEGORIES = ("debugging", "sql", "design", "dsa", "frontend", "backend", "logic", "concept")

_DEBUG = re.compile(
    r"\b(bug|what(?:'s| is) wrong|why (?:does|is|doesn't|isn't)|fix (?:this|the)|not working|"
    r"doesn't work|stack ?trace|exception|what (?:will|does) (?:this|it) (?:print|output|return)|"
    r"output of|find the (?:bug|error|issue)|memory leak|race condition|deadlock)\b",
    re.IGNORECASE,
)
_SQL = re.compile(
    r"\b(sql|select\b|group by|inner join|left join|outer join|window function|partition by|"
    r"having|subquery|cte|normali[sz]ation|index(?:es|ing)? on|acid|transaction isolation|"
    r"stored procedure|query (?:plan|optimi[sz]|performance)|second highest|nth highest)\b",
    re.IGNORECASE,
)
_DESIGN = re.compile(
    r"\b(system design|design (?:a|an|the) [a-z ]{0,30}(?:system|service|platform|architecture|"
    r"api|feed|shortener|chat|cache|queue|scheduler|limiter|store|pipeline)|architect|"
    r"microservices?|scalab|high availability|load balanc|sharding|replication|consistency|"
    r"rate limiter|url shortener|news feed|notification system|event[- ]driven|cap theorem|"
    r"design patterns?)\b",
    re.IGNORECASE,
)
_DSA = re.compile(
    r"\b(array|subarray|substring|string|linked list|binary tree|binary search tree|\bbst\b|tree|"
    r"graph|heap|priority queue|stack|queue|deque|hash ?(?:map|table|set)|dictionary|two sum|"
    r"three sum|palindrome|anagram|permutations?|combinations?|subsets?|dynamic programming|"
    r"\bdp\b|knapsack|memoi[sz]ation|backtracking|recursion|bfs|dfs|breadth[- ]first|"
    r"depth[- ]first|traversal|inorder|preorder|postorder|sort(?:ing)?|merge sort|quick ?sort|"
    r"binary search|sliding window|two pointers?|prefix sum|intervals?|trie|union[- ]find|"
    r"disjoint set|topological|dijkstra|shortest path|minimum spanning|matrix|grid|island|"
    r"bit(?:wise)? manipulation|greedy|lru cache|lfu|reverse|rotate|kth (?:largest|smallest)|"
    r"longest|shortest|maximum|minimum|contiguous|big[- ]?o|time complexity|space complexity|"
    r"leetcode|hackerrank|algorithm|data structure|o\(n)\b",
    re.IGNORECASE,
)
_FRONTEND = re.compile(
    r"\b(react|vue|angular|svelte|next\.?js|nuxt|component|props|state management|redux|"
    r"zustand|use(?:effect|state|memo|callback|ref)|hooks?|virtual dom|reconciliation|"
    r"css|flexbox|grid layout|html|dom|event (?:loop|bubbling|delegation)|closure|hoisting|"
    r"promise|async/await|webpack|vite|accessibility|a11y|responsive|browser|rendering|"
    r"hydration|ssr|csr|tailwind|react native|flutter|swiftui|jetpack compose|android|ios)\b",
    re.IGNORECASE,
)
_BACKEND = re.compile(
    r"\b(api|rest(?:ful)?|graphql|endpoint|middleware|orm|jwt|oauth|authentication|authori[sz]ation|"
    r"session|cookie|cors|pagination|idempoten|rate limit|webhook|django|flask|fastapi|"
    r"spring|express|nestjs|laravel|rails|asp\.net|dependency injection|queue|worker|celery|"
    r"kafka|redis|cache|docker|kubernetes|ci/cd|terraform|aws|deploy|migration|logging|"
    r"observability|testing|unit test|mock)\b",
    re.IGNORECASE,
)
_LOGIC = re.compile(
    r"\b(if[/ ]else|else if|if statement|switch|ternary|conditional|condition|boolean|"
    r"fizz ?buzz|leap year|truth table|short[- ]circuit|nested if|logic)\b",
    re.IGNORECASE,
)
_CONCEPT = re.compile(
    r"\b(what is|what are|explain|difference between|how does|how do|when (?:would|should) you|"
    r"pros and cons|compare|why (?:use|would))\b",
    re.IGNORECASE,
)
_TASK = re.compile(
    r"\b(write|implement|code|program|build|create|design|develop|complete|fix|debug|optimi[sz]e|"
    r"refactor|solve|return|given)\b.{0,80}\b(function|method|class|algorithm|query|script|api|"
    r"endpoint|program|code|solution|logic|loop|recursion|schema|array|string|list|tree|graph|"
    r"linked list|matrix|stack|queue|hash|sql|component|hook|service|middleware)\b",
    re.IGNORECASE | re.DOTALL,
)
_IMPERATIVE = re.compile(
    r"\b(given|return|find|write|implement|reverse|count|merge|rotate|detect|check|determine|"
    r"validate|remove|sort|flatten|compute|calculate|print|traverse|search|insert|delete)\b",
    re.IGNORECASE,
)
_CODE_SHAPE = re.compile(
    r"(def |function |class |=>|\{\s*$|;\s*$|SELECT |#include|public static|const \w+ =|"
    r"import \w+|console\.log|print\()",
    re.MULTILINE,
)
_PERSONAL = re.compile(
    r"\b(tell me about|walk me through your|why (?:do you|are you)|"
    r"(?:strengths?|weakness(?:es)?)|about yourself|a time when|biggest challenge|"
    r"where do you see|why should we)\b",
    re.IGNORECASE,
)


def is_technical(question: str) -> bool:
    """True for a turn that asks for code, a query, logic, complexity or a design. Words alone
    ("tell me about a time...") never match, so a general interview keeps its short notes."""
    q = " ".join(question.split())
    return bool(
        _TASK.search(q)
        or _SQL.search(q)
        or _DESIGN.search(q)
        or _DEBUG.search(q)
        or _LOGIC.search(q)
        or (_DSA.search(q) and ("?" in q or _IMPERATIVE.search(q)))
        or _CODE_SHAPE.search(question)
    )


def wants_code(question: str, kind: str) -> bool:
    """Use the technical (code) answer for this turn. In a technical interview anything that is a
    question and is not about the person gets it; in a general one only a clear coding task."""
    if is_technical(question):
        return True
    if kind != "technical" or _PERSONAL.search(question):
        return False
    q = " ".join(question.split())
    return "?" in q or any(r.search(q) for r in (_DSA, _FRONTEND, _BACKEND))


def category(question: str) -> str:
    """The kind of technical question, which decides the extra instructions it gets."""
    q = " ".join(question.split())
    for name, rx in (
        ("debugging", _DEBUG),
        ("sql", _SQL),
        ("design", _DESIGN),
        ("dsa", _DSA),
        ("frontend", _FRONTEND),
        ("backend", _BACKEND),
        ("logic", _LOGIC),
    ):
        if rx.search(q):
            return name
    return "concept" if _CONCEPT.search(q) else "dsa" if _TASK.search(q) else "concept"


def stack_labels(stack: str) -> str:
    """The labels for a stored comma-separated list of framework ids, unknown ids dropped."""
    return ", ".join(FRAMEWORKS[s][0] for s in stack.split(",") if s in FRAMEWORKS)


def clean_stack(ids: list[str]) -> str:
    """A list of framework ids, stored: known ids only, no repeats, at most six."""
    seen: list[str] = []
    for i in ids:
        if i in FRAMEWORKS and i not in seen:
            seen.append(i)
    return ",".join(seen[:6])


def system_for(question: str) -> str:
    """The base technical instructions plus the module for this kind of question."""
    return load_prompt("coding") + "\n\n" + load_prompt(f"coding_{category(question)}")
