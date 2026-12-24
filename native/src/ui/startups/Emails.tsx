import { useState } from "react";

import { useChange } from "@/lib/data";
import { type HuntSettings, type HuntTemplate, hunt } from "@/lib/outreach";
import { Links } from "../Links";
import { Details, type Mail, Names, Write, asRows, filled } from "../Mail";
import { Stepper, range } from "../Stepper";
import { c } from "../theme";
import { Button, Card, Fail, Fold, Note, T, Toggle } from "../kit";

const DAY = 86_400_000;
const hour = (h: number) => `${String(h).padStart(2, "0")}:00`;

/** The person's own words, used exactly as written, and when they go. */
export function Emails({ t, settings }: { t: HuntTemplate; settings: HuntSettings }) {
  const [first, setFirst] = useState({ subject: t.first_subject, body: t.first_body });
  const [follow, setFollow] = useState({ subject: t.follow_subject, body: t.follow_body });
  const [details, setDetails] = useState(asRows(t.variables));
  const [followOn, setFollowOn] = useState(t.follow_up_enabled);
  const [wait, setWait] = useState(t.follow_up_days);
  const [from, setFrom] = useState(t.window_start);
  const [to, setTo] = useState(t.window_end);
  const [notBefore, setNotBefore] = useState(t.send_not_before);
  const [auto, setAuto] = useState(settings.auto_send);
  const [editing, setEditing] = useState(!t.first_body.trim());

  const values = () => filled(details);
  const look = (which: "first" | "follow") => (m: Mail) =>
    hunt.preview({ which, ...m, variables: values() });
  const save = useChange(
    async (on: boolean) => {
      const saved = await hunt.template({
        use_template: true,
        first_subject: first.subject,
        first_body: first.body,
        follow_subject: follow.subject,
        follow_body: follow.body,
        variables: values(),
        follow_up_enabled: followOn,
        follow_up_days: wait,
        send_not_before: notBefore,
        window_start: from,
        window_end: to,
      });
      if (on) {
        const { mailbox: _, ready: __, prefilled: ___, paused: ____, ...rest } = settings;
        await hunt.save({ ...rest, enabled: true, auto_send: auto });
      }
      return { on, redrafted: saved.redrafted ?? 0 };
    },
    ["hunt"],
  );
  // whole days from today; the hour stays the one saved, or the start of the sending hours
  const start = notBefore ? new Date(notBefore) : null;
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const today = midnight(new Date());
  const ahead = start ? Math.max(0, Math.round((midnight(start) - today) / DAY)) : 0;
  const setAhead = (n: number) => {
    if (n === 0) return setNotBefore(null);
    const d = new Date(today);
    d.setDate(d.getDate() + n);
    d.setHours(start?.getHours() ?? from, start?.getMinutes() ?? 0);
    setNotBefore(d.toISOString());
  };
  const setAt = (h: number) => {
    const d = new Date(start!);
    d.setHours(h, 0);
    setNotBefore(d.toISOString());
  };

  const done = save.data ? (
    <Note tone="good">
      {save.data.on ? "Saved and on." : "Saved."}
      {save.data.redrafted ? ` ${save.data.redrafted} waiting for you were rewritten.` : ""}
    </Note>
  ) : null;

  if (!editing)
    return (
      <>
        {done}
        <Card title={first.subject || "First email"}>
          <Links>{first.body.trim()}</Links>
          <T kind="small" style={{ color: c.ink }}>
            Weekdays {hour(from)}–{hour(to)}
            {start && ahead ? `, from ${start.toLocaleDateString()}` : ""} ·{" "}
            {followOn ? `follow-up after ${wait} ${wait === 1 ? "day" : "days"}` : "no follow-up"}
          </T>
          <Button
            kind="soft"
            label="Edit"
            onPress={() => {
              save.reset();
              setEditing(true);
            }}
          />
        </Card>
      </>
    );

  return (
    <>
      {!first.body.trim() ? (
        <Button
          kind="soft"
          label="Start from an example"
          onPress={() => {
            setFirst({ subject: t.starter.first_subject, body: t.starter.first_body });
            setFollow({ subject: t.starter.follow_subject, body: t.starter.follow_body });
            if (!details.some((d) => d.name.toLowerCase().includes("portfolio")))
              setDetails([...details, { name: "portfolio_link", value: "" }]);
          }}
        />
      ) : null}
      <Write title="First email" mail={first} set={setFirst} preview={look("first")} />
      <Write title="Follow-up" mail={follow} set={setFollow} preview={look("follow")} />
      <Card>
        <Fold title="Filled in for you" open={false}>
          <Names of={t.builtin} />
          <T kind="small">Auto-Apply uses your first email too. For a job it also fills in:</T>
          <Names of={t.job_builtin ?? {}} />
        </Fold>
        <Fold title="Your details" open={t.unknown.length > 0 || details.length > 0}>
          {t.unknown.length ? (
            <Note tone="warn">No value yet for {t.unknown.join(", ")}.</Note>
          ) : null}
          <Details rows={details} set={setDetails} />
        </Fold>
      </Card>
      <Card title="When they go">
        <Stepper
          label="First ones"
          value={ahead}
          values={range(0, 90)}
          show={(n) =>
            n === 0
              ? "Now"
              : new Date(today + n * DAY + DAY / 2).toLocaleDateString(undefined, {
                  day: "numeric",
                  month: "short",
                })
          }
          onChange={setAhead}
        />
        {start && ahead ? (
          <Stepper
            label="At"
            value={start.getHours()}
            values={range(0, 23)}
            show={hour}
            onChange={setAt}
          />
        ) : null}
        <Stepper
          label="Weekdays"
          value={from}
          values={range(0, to - 1)}
          show={hour}
          onChange={setFrom}
        />
        <Stepper
          label="Until"
          value={to}
          values={range(from + 1, 24)}
          show={hour}
          onChange={setTo}
        />
        <Toggle label="Follow up once" value={followOn} onChange={setFollowOn} />
        {followOn ? (
          <Stepper label="Days to wait" value={wait} values={range(1, 30)} onChange={setWait} />
        ) : null}
        <Toggle
          label="Send without asking me"
          hint={auto ? undefined : "You approve each one first"}
          value={auto}
          onChange={setAuto}
        />
      </Card>
      <Fail error={save.error} />
      {(["Save and turn on", "Save"] as const).map((label, i) => (
        <Button
          key={label}
          kind={i ? "soft" : "primary"}
          label={label}
          busy={save.isPending && save.variables === !i}
          disabled={save.isPending || !first.body.trim() || !first.subject.trim()}
          onPress={() => save.mutate(!i, { onSuccess: () => setEditing(false) })}
        />
      ))}
    </>
  );
}
