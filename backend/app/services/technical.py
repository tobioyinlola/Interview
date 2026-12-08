"""Technical interviews: which turns are coding, SQL or design tasks, and the languages offered."""

import re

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

_TASK = re.compile(
    r"\b(write|implement|code|program|build|create|design|develop|complete|fix|debug|optimi[sz]e|"
    r"refactor|solve|return|given)\b.{0,80}\b(function|method|class|algorithm|query|script|api|"
    r"endpoint|program|code|solution|logic|loop|recursion|schema|array|string|list|tree|graph|"
    r"linked list|matrix|stack|queue|hash|sql)\b",
    re.IGNORECASE | re.DOTALL,
)
_TERMS = re.compile(
    r"\b(time complexity|space complexity|big[- ]?o|o\(n|leetcode|two sum|palindrome|fizz ?buzz|"
    r"binary search|linked list|hash ?map|dynamic programming|recursion|data structure|"
    r"sql query|select\s.+\sfrom|group by|inner join|left join|write a query|pseudocode|"
    r"if/else|if else|else if|switch statement|ternary|edge case|unit test|system design|"
    r"design a|rate limiter|lru cache|race condition|deadlock|index(?:es|ing)? on)\b",
    re.IGNORECASE | re.DOTALL,
)
_CODE_SHAPE = re.compile(r"(def |function |class |=>|\{\s*$|;\s*$|SELECT |#include|public static)")


def is_technical(question: str) -> bool:
    """True for a turn that asks for code, a query, logic, complexity or a design. Words alone
    ("tell me about a time...") never match, so a general interview keeps its short notes."""
    q = " ".join(question.split())
    return bool(_TASK.search(q) or _TERMS.search(q) or _CODE_SHAPE.search(question))


_PERSONAL = re.compile(
    r"\b(tell me about|walk me through your|why (?:do you|are you)|"
    r"(?:strengths?|weakness(?:es)?)|"
    r"about yourself|a time when|biggest challenge|where do you see|why should we)\b",
    re.IGNORECASE,
)


def wants_code(question: str, kind: str) -> bool:
    """Use the technical (code) answer for this turn. In a technical interview anything that is not
    clearly a question about the person gets it; in a general one only a clear coding task does."""
    if is_technical(question):
        return True
    return kind == "technical" and "?" in question and not _PERSONAL.search(question)
