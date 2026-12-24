# Plans, wallet and referral codes

| | Free | Pro |
|---|---|---|
| Applications a day (at most) | 3 | 20 |
| In naira | nothing | ₦5,000 for 7 days, ₦10,000 for 14, ₦21,430 for 30 |
| In dollars | nothing | $5 for 7 days, $10 for 14, $21.50 for 30 |

Each price is set once, for a week (`PRO_WEEK_KOBO`, default 500000, and `PRO_WEEK_USD_CENTS`, default
500), and the rest follows in proportion, rounded up to ₦10 or 10 cents. The least anyone can buy is 7
days. The wallet holds **days**, not money, so what someone bought never changes when a price does, and
naira and dollars can be mixed.

Which currency people see first: the one they last paid in, else naira when their device's time zone is
Nigeria's (`Africa/Lagos`), else dollars. A ₦/$ switch is on the screen. `PAY_CURRENCIES` (default
`NGN,USD`) says which are offered; with one, the switch goes away.

## How a day is taken

* `billing.days` runs on the worker every 5 minutes (`workers/handlers/billing.py`).
* One day is taken per calendar day, in the person's own time zone, while Auto-Apply is on. Paused,
  stopped or finished: nothing is taken.
* The day someone tops up an empty wallet is not charged, so paying at 11 pm does not cost a day.
* An email goes out when 3 days and 1 day are left, and on the last day. Then the limit is 3 again.
* The limit is enforced where an application is claimed (`outbox.claim_next`), for the desktop app and
  the server alike. Startup outreach and interviews are not limited by the plan.
* Topping up or claiming free days raises the person's own daily limit to 20. They can lower it.

## Payments (Paystack)

1. Set `PAYSTACK_SECRET_KEY` on the API **and** the worker. Until then the app says "Payments open soon".
   Start with a test key (`sk_test_...`).
2. In Paystack, set the webhook URL to `https://<api>/api/billing/paystack/webhook`.
3. For dollars, ask Paystack to switch on international payments and USD for the business (a Nigerian
   business needs a dollar account at a bank they accept). Until they do, set `PAY_CURRENCIES=NGN`:
   otherwise the dollar button only says the payment page could not be opened.

Money is added only after we ask Paystack's verify API and it reports success for the exact
amount and currency we asked for. The webhook and the page the person returns to only trigger that question. If neither happens,
the worker asks again for 48 hours. `wallet_entries.reference` is unique, so nothing is added twice.

Not verified yet: this was built and tested against a stand-in, because paystack.com cannot be reached
from the build environment. Make one test-key payment before going live. Paystack has also announced a
newer signature header; if webhooks start answering 401, that is why (payments still arrive through the
other two routes).

The iPhone app shows the wallet but no way to pay: Apple does not allow it outside the US without
its own payment system. Google Play has a similar policy to check before publishing there.

## Referral codes

Five friends = 7 free days of Pro, claimed on the Invite friends page. The friend types the code at
sign-up. Old `?ref=` links still work: they fill the code in.

What stops one person making five accounts:

| Check | When |
|---|---|
| The email must be confirmed; +tags and Gmail dots are seen as one mailbox | sign-up |
| Same browser as any other account; same device and network as the inviter or their other friends | sign-up |
| The friend must switch on Auto-Apply, with a CV and preferences | before counting |
| Same CV, phone number, mailbox or LinkedIn as any other account | before counting |
| Throwaway email services | before counting |

Anything suspicious is **held**, not refused, and an admin can release it (Admin, Referrals).
Separately, Auto-Apply will not start on a second account with the same CV, phone, mailbox or LinkedIn
as one in use in the last day, so nobody gets 3 free a day several times over.

It cannot stop someone with a different device, phone number and a rewritten CV for each account. That
costs more effort than the ₦5,000 week it earns. Phone verification by SMS would be the next step.

`PLANS_ENABLED=false` turns all plan limits off.
