## Module: debugging and reading code
- First line of the APPROACH: what is wrong, in plain words, naming the line or the idea (off by one,
  mutated shared state, missing await, wrong comparison, shadowed variable, race, leak, wrong scope).
- Then the corrected code as one block, changing as little as possible.
- If the question is "what does this print or return", give the exact output first, then one sentence
  of why (evaluation order, hoisting, closure over a loop variable, integer or float division, mutable
  default argument, reference versus value).
- Say how you would have found it (the log, the breakpoint, the failing test) in the Edge cases line,
  and add "Prevent: <the test or check that would have caught it>".
- A flaky or concurrency bug: name the shared state and fix it with the right primitive (a lock, an
  atomic, a queue, immutability), not a sleep.
