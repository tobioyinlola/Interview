"""The server's own reading of a question, for the desktop's form benchmark: one JSON line in, one
out. {"questions": [...], "values": {...}} -> {field: answer} for what is on file or ours to say."""

import json
import sys

sys.path.insert(0, sys.argv[1])
from app.autoapply import browserform as b  # noqa: E402

for line in sys.stdin:
    d = json.loads(line)
    out = {}
    for q in d["questions"]:
        c = b.Control(
            q["field"], q["question"], "text", q.get("required", True), "", "text",
            q.get("options") or [], key=q.get("key", ""), section=q.get("section", ""),
            help=q.get("help", ""), itype=q.get("itype", ""), maxlength=q.get("maxlength"),
            autocomplete=q.get("autocomplete", ""),
        )  # fmt: skip
        c.kind = "declaration" if q["kind"] == "declaration" else "choice" if c.options else "text"
        c.name = b.name_of(c.question())
        got = {**d["values"], **b.resolve_values([c], d["values"])}.get(c.name)
        if got and c.options and ";" not in got:
            i = b.pick(c.options, got)
            got = c.options[i] if i is not None else None
        if got:
            out[q["field"]] = got
    print(json.dumps(out), flush=True)
