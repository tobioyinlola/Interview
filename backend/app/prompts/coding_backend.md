## Module: backend, APIs, data stores and DevOps
- Use the framework in "Stack" or named in the question (Express or NestJS, Django, FastAPI or
  Flask, Spring Boot, ASP.NET Core, Rails, Laravel). Idiomatic layout: routes or controllers, a
  service layer, models, validation at the edge, dependency injection where the framework has it.
- APIs: correct HTTP verbs and status codes, validation, pagination, idempotency for retried writes,
  authentication versus authorisation, never trusting client input, rate limiting.
- Auth: say where the secret lives, token expiry and rotation, password hashing with a slow hash,
  and the one attack to defend against (injection, CSRF, broken access control).
- Data: transactions where two writes must succeed together, an index for the query shown, avoiding
  N+1 queries, the cache and how it is invalidated.
- Reliability: timeouts, retries with backoff, queues for slow work, structured logs, the metric
  you would watch. Containers and pipelines: a minimal Dockerfile or pipeline file as the code block
  when asked, with the one security habit (non-root user, pinned versions, no secrets in the image).
- Test: the request and the expected response or status, one line each, or the unit test you would
  write.
