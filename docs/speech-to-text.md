# Speech to text: Deepgram first, OpenAI behind it

Live interviews send the computer's audio to the server, which relays it to a transcriber and sends
captions back (`app/services/live.py`). The same provider also transcribes a single missed sentence
(`transcribe_segment`).

## Which one is used (`STT_PROVIDER`)

* `auto` (default): **Deepgram** when `DEEPGRAM_API_KEY` is set, with **OpenAI** as the automatic
  backup when `OPENAI_API_KEY` is set too. With only one key, that one is used alone.
* `deepgram` or `openai`: that provider only.

## What "backup" means (`app/adapters/deepgram_stt.py`, `FallbackStt`)

* A live connection that cannot be opened goes to OpenAI at once, and Deepgram is not tried again
  for a minute so a Deepgram outage does not add a delay to every interview.
* A connection that drops or errors mid-interview moves to OpenAI by itself. The audio of the
  sentence in progress (up to four seconds, cleared at each finished sentence) is played to OpenAI
  again, so the person sees a short pause, not an error.
* A single missed sentence is tried on Deepgram, then OpenAI.
* `provider_calls{kind="stt",op="fallback"}` counts every move to the backup.

## What it sends Deepgram

Raw 16-bit mono PCM at the browser's rate, interim results on, a question ending after
`DEEPGRAM_ENDPOINTING_MS` (500) of silence, punctuation and smart formatting, and key terms (the
role, the company and the role's jargon) so names are spelled right. The default model is Nova-3
(`DEEPGRAM_MODEL`; older models use `keywords` instead of `keyterm`, handled).

## Cost

`PRICE_DEEPGRAM_PER_MINUTE` (0.0077) against OpenAI's `PRICE_STT_PER_MINUTE` (0.017). The back office
cost view and the spend counter use the price of the provider used first. Check Deepgram's current
price list: the number was entered from memory.

## Not checked against the live service

The build environment could not reach api.deepgram.com. The adapter follows Deepgram's documented
protocol and is tested against a local server that speaks it. Before relying on it: start a live
interview with only `DEEPGRAM_API_KEY` set and `STT_PROVIDER=deepgram`, say a question, and confirm
that captions appear while you speak and that the finished question arrives as one line. Then
remove the key (or set a wrong one) and confirm the interview carries on through OpenAI.

## What Deepgram cannot do here

It only turns speech into text. Writing the live answers, company research, practice scoring and
reading CVs need a text-writing model and stay on OpenAI.
