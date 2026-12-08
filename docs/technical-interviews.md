# Technical interviews

A session has a **kind**: `general` (the default, short speaking notes) or `technical`, plus a
`code_language`. They are chosen on the Start an interview page ("What are the questions like?").

## What a technical session does

- A turn that asks for code, a function, a SQL query, debugging, conditional logic, complexity or a
  design is answered with the **coding prompt** (`backend/app/prompts/coding.md`): the approach in
  a few sentences to say aloud, a complete code block in the chosen language, complexity, edge
  cases, and example tests.
- In a technical session anything that is a question and is not about the person ("tell me about a
  time…", strengths, weaknesses) also gets the coding prompt. In a general session only a clear
  coding task does (`app/services/technical.py`).
- Coding answers have a longer output limit (`SUGGEST_CODE_MAX_OUTPUT_TOKENS`, default 1800) and
  time limit (`SUGGEST_CODE_TOTAL_TIMEOUT_SECONDS`, default 60). Code is not checked against the CV
  for invented facts.
- The live page and the review page show code in a box with a **Copy** button. A problem can be
  typed or pasted (up to 6,000 characters) into the question box; Shift+Enter makes a new line.

## Level, frameworks and question types

- **Level** (setup page, "Pitch answers at"): junior, mid-level, senior, staff or principal. Empty
  means "from my profile". It changes the depth: juniors get a plain explanation and the standard
  approach; seniors get trade-offs, failure modes and what they would change at scale.
- **Frameworks and tools** (up to six, optional): React, Next.js, Vue, Angular, Django, Spring Boot,
  .NET, Kubernetes, AWS, PostgreSQL and more (`FRAMEWORKS` in `app/services/technical.py`, mirrored
  in `frontend/src/features/session/modes.tsx`). They are stored on the session (`tech_stack`,
  `tech_level`, migration 0049) and given to every answer, so idioms and APIs match the stack.
- **Per-type modules** (`app/prompts/coding_<type>.md`): each question is sorted by pattern into
  data structures and algorithms, SQL, system design, frontend, backend, debugging, logic or
  concept, and gets the matching instructions on top of the base prompt. DSA answers name the
  pattern, give the brute force, then the better solution with complexity.
- **Follow-ups** ("make it iterative", "what if the input is huge?") are answered against the
  previous code answer in the session, which is passed to the model.
- `OPENAI_CODE_MODEL` (optional) sets a stronger model for code turns only.

## Limits

- The answer is written by the model and is **not run**. The Test lines are examples to check by
  hand. Treat the code as a strong first draft.
- The assistant hears the interviewer and reads what is typed or pasted. It does not read a shared
  screen or a code editor.
- Needs OpenAI (or the answer model) to be on. With `OPENAI_DISABLED=true` no answer is written.
- The same rules as every session apply: mock, authorised assistance and standard modes, and the
  app stays hidden from screen sharing.
