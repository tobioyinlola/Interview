# Credits, wallet and referral codes

| | Free | With credits |
|---|---|---|
| Applications a day | the first 3 | up to 20 in all, 1 credit for each that is not free |
| Interviews with live answers | 1, when an admin has switched them on for the person | more can be added by an admin; not for sale |

The free ones are for good. `FREE_APPLICATION_DAYS=7` would end them 7 days after sign-up, with an email
(accounts made before 26 December 2026 count from that day, `plans.FREE_DAYS_SINCE`).

Interviews are on request (`INTERVIEWS_BY_REQUEST`, on by default): someone asks on the Interview page, an admin
switches them on under Admin → Users, and they are told by email. Until then they can neither start one nor
have a company researched. Admins always can. An interview listens for at most `INTERVIEW_MAX_MINUTES` (45).
`ENFORCE_SESSION_CREDITS=false` stops counting interviews. One in which nothing was heard or answered is
given back when it ends.

| Pack | Naira | Dollars | Each application |
|---|---|---|---|
| 50 credits | ₦5,000 | $5 | ₦100 / $0.10 |
| 110 credits | ₦10,000 | $10 | ₦91 / $0.09 |
| 250 credits | ₦21,000 | $21 | ₦84 / $0.08 |

Packs are set with `CREDIT_PACKS_KOBO` (default `50:500000,110:1000000,250:2100000`) and
`CREDIT_PACKS_USD_CENTS` (`50:500,110:1000,250:2100`), each `credits:price`. Only those can be bought. The
wallet holds **credits**, not money, so what someone bought never changes when a price does, and naira and
dollars can be mixed. Credits do not expire.

Which currency people see first: the one they last paid in, else naira when their device's time zone is
Nigeria's (`Africa/Lagos`), else dollars. A ₦/$ switch is on the screen. `PAY_CURRENCIES` (default
`NGN,USD`) says which are offered; with one, the switch goes away.

## Sharing to unlock the free ones

New people share RoleQuiver in `SHARES_TO_UNLOCK` (3) of five places before their free applications
start: WhatsApp Status, X, LinkedIn, Facebook, Telegram. `SHARE_TO_UNLOCK=false` turns it off for
everybody at once. It never applies to accounts made before it, to anyone who signs up in an app
version without the Share page, or in the iPhone app (Apple does not allow it). Paid credits work
without it.

Everyone has their own link per place (`/s/...`). No network tells other sites who posted what, so a
share counts when that network reads the link to draw its preview, or when somebody else opens it.
Opening your own link does not count. So: a post that is deleted later still counts, and someone who
starts a post and never sends it may count. If a share is missed, staff can press **Unlock for them**
on the person's page. The picture is `frontend/public/share.png`; the words are in
`app/services/shares.py`.

## How a credit is used

* When an application starts going out (`outbox.claim_next` → `plans.cover`) it takes one of the day's free
  places or, when those are used, a credit. This happens under a lock, for the desktop app and the
  server alike, so two of them can never spend the same credit.
* If nothing was sent (a failure, a skip, a question only the person can answer, a crash before sending),
  the credit goes back by itself (`plans.give_back`).
* If it is unclear whether one went, the credit stays used until the person says it did not go through.
* `wallet_entries` has a line for every change, each with a unique reference, and the lines add up to
  `wallets.credits`. The database refuses a balance below zero. People see one line a day for what they used.
* The person's own daily limit always holds. Adding credits raises it (to 10) only when it is 3 or less,
  where the credits would never be used.
* An email goes out at 10 credits left and at none (`billing.wallets`, every 5 minutes on the worker).
* Startup outreach, founder introductions and interviews do not use credits.

Migration 0056 turned days of Pro into credits at the same price (7 days = 50 credits, rounded up).

## Payments (Bachs)

1. In the Bachs dashboard (live, not sandbox): **Developer Portal > API keys**, create a key with only
   `payments:read` and `payments:write`. Set it as `BACHS_SECRET_KEY` on the API **and** the worker.
2. **Developer Portal > Webhooks > Add destination**: `https://<api>/api/billing/bachs/webhook`, with the
   events `checkout.completed`, `checkout.expired`, `collection.succeeded`, `refund.paid` and
   `dispute.lost`. Set its signing secret as `BACHS_WEBHOOK_SECRET` on the API.
3. **Settings > Checkouts**: switch on the ways to pay (Nigerian card, bank transfer, OPay, international
   cards) and Adaptive Pricing, which shows the dollar price in the person's own currency. Set who pays
   the processing fee: when the customer does, they are asked for a little more than the app says.
   Bachs cannot refund a bank transfer or OPay payment.

The key's prefix decides which Bachs is asked: `sk_live_` the real one, anything else the sandbox. A
sandbox key takes pretend cards, so with `ENVIRONMENT=production` payments stay closed with one. Until
Bachs has approved dollar cards, set `PAY_CURRENCIES=NGN`.

Prices are ours: `CREDIT_PACKS_KOBO` and `CREDIT_PACKS_USD_CENTS`, sent as a plain amount, so there are no
products to keep in Bachs. Credits are added only after we ask Bachs about that checkout and it says it was
paid at exactly our price. The webhook and the page people return to only trigger that question. If neither
happens, the worker asks again for 48 hours. `wallet_entries.reference` is unique, so nothing is added twice.

A payment refunded in full, or a lost dispute, takes back the credits it bought, as far as they are still
there. A partial refund changes nothing: adjust it by hand if it should.

The iPhone app shows the wallet but no way to pay: Apple does not allow it outside the US without
its own payment system. Google Play has a similar policy to check before publishing there.

## Referral codes

Five friends = 50 free credits (`REFERRAL_REWARD_CREDITS`), claimed on the Invite friends page. The friend types the code at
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
as one in use in the last day, so nobody gets a free week several times over.

It cannot stop someone with a different device, phone number and a rewritten CV for each account. That
costs more effort than the ₦5,000 of credits it earns. Phone verification by SMS would be the next step.

`PLANS_ENABLED=false` turns all plan limits off.
