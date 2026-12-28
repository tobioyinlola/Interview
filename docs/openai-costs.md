# OpenAI cost and answer speed

## Which model does what

| Job | Setting | Default | Why |
| --- | --- | --- | --- |
| Live answer outlines (streamed during an interview) | `OPENAI_ANSWER_MODEL` | `gpt-4.1-mini` | the one thing people read while talking: it must follow the format and stay grounded |
| Fallback when the answer model is slow or failing | `OPENAI_ANSWER_FALLBACK_MODEL` | `gpt-4o-mini` | a different, quick model for when the answer model is slow or failing |
| Company brief and end-of-session scoring (what people read afterwards) | `OPENAI_RESEARCH_MODEL` | `gpt-4.1-mini` | written for a person, checked against sources |
| **Background jobs against a fixed shape**: reading a CV, writing answers to form questions, tailoring, startup research, the web-search call | `OPENAI_LIGHT_MODEL` | `gpt-4o-mini` | code checks the result (options must be the form's own, numbers must be in the CV). `gpt-4.1-nano` is cheaper still, but **this account answered "model_not_found" for it** on 2026-11-30, so it is not the default. If `gpt-4o-mini` is ever refused too, the app uses `gpt-4.1-mini` by itself (see the end of this page) |
| Speech to text | `STT_PROVIDER` | Deepgram, OpenAI as backup | see `speech-to-text.md` |

If the answer quality drops after a change, set the variable back (for example
`OPENAI_LIGHT_MODEL=gpt-4.1-mini`); nothing else needs to change. To try the cheapest model for live
answers too, set `OPENAI_ANSWER_MODEL=gpt-4.1-nano` and watch the "grounding flags" and the answers
for a few interviews first. Each saved answer records which model wrote it.

## What a live answer costs, and what was cut

Most of a live answer's cost is not the answer: it is the CV and the company brief sent with every
question (several thousand words). So:

* **The same start every time, cached.** The CV and brief come first in the prompt and the question
  last, and each call carries a `prompt_cache_key` per session, so OpenAI re-reads them at the
  cheaper cached price and starts sooner.
* **Less sent.** The CV is cut at 12,000 characters (was 16,000) and the brief at 4,500 (was 6,000).
* **A hard cap on length**: `SUGGEST_MAX_OUTPUT_TOKENS` (450). The prompt asks for about 130 words.
* **Cheaper searches**: the company web search asks for the least page text (`search_context_size:
  low`) and runs on the light model; each source is read in full afterwards anyway.

## What a live answer waits for, and what was cut

From the end of the question to the first word of the answer:

1. **Speech service pause**: Deepgram hands over a piece after `DEEPGRAM_ENDPOINTING_MS` of quiet
   (350 ms, was 500).
2. **The app's wait for the rest of the question** (`features/session/timing.ts`): after a question
   mark 0.7 s (was 1.5), after a statement 1.0 s (was 2.0), after a sentence that stopped mid-thought
   2.2 s (was 3.5), after "I have a few questions" 4 s (was 6), and the "still talking" guard 0.45 s
   (was 0.7). More speech in the meantime still starts the wait over, so a question that comes in
   pieces is still answered as one; the price of the shorter waits is that a long pause inside one
   question can now start an answer early (ask again, or let the next piece replace it).
3. **The server**: waiting for the question to be saved is at most 0.15 s (was 0.5), and a first word
   that has not arrived in 3.5 s (was 5) moves to the fallback model.
4. **The model**: a smaller start and a cached one (see above).

These numbers are the knobs: the timings are in `timing.ts`, the rest are environment variables
(`SUGGEST_FIRST_TOKEN_TIMEOUT_SECONDS`, `SUGGEST_MAX_OUTPUT_TOKENS`, `DEEPGRAM_ENDPOINTING_MS`).

## A model the account cannot use

If OpenAI answers `model_not_found` for a model (the account does not offer it, or it was retired),
the app notes it for the life of the process (log line "model not available to this key") and
retries that call, and every later one, on the main model. So a wrong cheaper-model setting costs
one failed call, not every job. To use a cheaper model, set it in Railway and watch the logs for
that line; if it appears, the account does not have it.

## What was removed to cut the bill

| Was | Now | Switch back |
| --- | --- | --- |
| A model wrote a cover note for **every** prepared application | None. A form's cover-letter box says the person's own first email (with the job filled in), or, with none written, a short plain note from the verified facts (role, latest job, "my CV is attached") | `AUTOAPPLY_AI_COVER_NOTE=1` |
| Two web searches for every company brief (each is billed per call) | One (what the company does and its news) | `RESEARCH_SEARCHES=2` |
| Email applications: a model-written cover note | The person's own first email, no model (they must write it before email applications go) | n/a |
| Live answers: the whole CV and brief re-sent at full price on every question | Cached per session, trimmed, capped in length | see above |

## What an application may cost

Answering forms is the only model call an application makes, and it is limited three ways:

* **Only when something required has no answer.** Optional questions are answered along with a required one,
  never by a call of their own (`AUTOAPPLY_AI_OPTIONAL=true` brings that back). Saved answers cost nothing.
* **Per person:** 2 calls a day for each application they can send that day (`AUTOAPPLY_AI_ANSWERS_PER_APPLICATION`),
  so 6 on the free 3. Paid credits raise it by themselves.
* **Everybody together:** 500 calls a day (`AUTOAPPLY_AI_ANSWERS_DAILY_TOTAL`). At about a tenth of a cent each
  that is roughly $15 a month at the very most. **Raise it as the platform grows**: about 2 to 3 for each active
  person a day.

At a limit nothing is lost: jobs whose forms need no new answer still go, the others wait for the next day
(UTC). `usage.answer_calls` holds the counts.

What still uses a model, and why it is kept: live answers (the product), the company brief and the
end-of-session scoring (read by the person), writing answers to a form's questions from the CV
(only when a required one has no saved answer), reading a CV on upload (once),
and, in the background, reading startup directories (weekly, a couple of pages per pass) and each
startup's site (once per startup).

## The always-on spender (found in the Railway logs, 2026-11-30)

The worker was calling OpenAI about **170 times an hour, all day**: every minute it read the next
four new startups' own sites (one model call each) from a backlog of thousands, whether or not
anybody was using startup outreach. That is the largest standing OpenAI cost.

Now research runs **only for regions somebody with startup outreach switched on has chosen, and not at
all when nobody has**, at most `HUNT_RESEARCH_PER_DAY` (40) startups a day. Set it to 0 to stop it,
or higher if outreach has many users. Directories are still read weekly and cost little.

`STARTUP_RESEARCH_ENABLED=false` (on the backend and the worker) stops both the directories and the
research, and nothing else: startups already on the list can still be written to.
