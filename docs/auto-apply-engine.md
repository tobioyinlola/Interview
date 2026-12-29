# The Auto-Apply engine

Every application ends in one of two ways: **proven to have arrived**, or **handed to the person with
one clear step left**. Nothing is ever called applied without proof, and nothing is ever guessed.

    job found -> form read -> answers planned -> gaps asked once -> page opened, checked against the
    plan, filled -> read back -> sent -> judged -> what was learned is stored

## Parts

| Part | File | Job |
|---|---|---|
| Meaning | `autoapply/meaning.py` | What a question asks: topic, about whom, which way round, for which place |
| Form memory | `autoapply/formbook.py` | The structure of each form, shared by everyone, with how often it worked |
| Reading ahead | `autoapply/readahead.py` | Reads a job's form before the person's turn, from the public definition or a look at the page |
| Gaps | `autoapply/gaps.py` | Missing answers, grouped by meaning, with how many jobs each one unlocks |
| Reader | `autoapply/scan_form.js` | Every control on the page, in frames, shadow roots and sections |
| Read-back | `autoapply/verify_form.js` | What the page really holds just before it is sent |
| Judge | `autoapply/judge.py` | Confirmed, refused, human check, or unknown, from what changed after the press |

## Rules that never bend

1. The form memory holds structure and wording of questions only. Never an answer, a name or a file.
2. Work permission, sponsorship, salary, notice, location, criminal record, clearance, licences and
   qualifications come from what the person told us. A model may never supply them.
3. A question about somebody else (a referee, a manager, an emergency contact) is never answered with
   the person's own details.
4. A negated question ("without sponsorship") is answered the right way round or not at all.
5. After the button is pressed, nothing is sent again unless it is certain that nothing arrived.
6. A human check, a login or an emailed code is never worked round. It goes to the person.
7. Text on an employer's page is data. It never gives the engine instructions.
8. An application that needs the person says so at once, and keeps all the work done so far.
9. The JavaScript shared by the server, the desktop app and the Tauri app stays identical.
