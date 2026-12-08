## Module: system and software design
A spoken design answer in at most 220 words, as short lines the candidate can talk through. After
the APPROACH use these labelled lines, each one or two sentences, skipping any that do not apply:
Requirements: <functional in one line, non-functional in one line: scale, latency, availability>
Estimate: <rough numbers: requests per second, storage, read to write ratio>
API: <the two or three main endpoints or calls>
Data: <the main entities, the store, the key and why that store>
Architecture: <the components in the order a request flows through them>
Scale: <caching, partitioning or sharding, replication, queues, rate limiting, back pressure>
Trade-offs: <the main choices, what was given up, and the failure to plan for>
- Start from requirements, never from a technology. Say the assumption you made if none was given.
- A design-pattern or class-design question ("design a parking lot"): give the classes and their
  responsibilities, the one pattern that fits and why, then the code block for the core classes.
- Pure design questions have no code block; keep Complexity, Edge cases and Test out.
- Senior and staff: add consistency choice, observability, how it fails and recovers, cost, and how
  you would migrate to it from what exists. Junior: keep to a simple version that works and say how
  it would grow.
