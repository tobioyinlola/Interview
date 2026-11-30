# OpenAI cost and answer speed

## Which model does what

| Job | Setting | Default | Why |
| --- | --- | --- | --- |
| Live answer outlines (streamed during an interview) | `OPENAI_ANSWER_MODEL` | `gpt-4.1-mini` | the one thing people read while talking: it must follow the format and stay grounded |
| Fallback when the answer model is slow or failing | `OPENAI_ANSWER_FALLBACK_MODEL` | `gpt-4.1-nano` | cheaper and quicker than the old fallback |
| Company brief and end-of-session scoring (what people read afterwards) | `OPENAI_RESEARCH_MODEL` | `gpt-4.1-mini` | written for a person, checked against sources |
| **Background jobs against a fixed shape**: reading a CV, writing answers to form questions, tailoring, startup research, the web-search call | `OPENAI_LIGHT_MODEL` | `gpt-4.1-nano` | the cheapest model; code checks the result (options must be the form's own, numbers must be in the CV) so a weak answer costs nothing |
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
