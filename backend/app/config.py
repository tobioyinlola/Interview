"""Settings read from environment variables only. No secret is ever returned by an endpoint."""

import hashlib
import hmac
from functools import lru_cache

from pydantic import SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    environment: str = "local"  # local | staging | production
    database_url: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/meetpractice"
    web_origin: str = "http://localhost:5173"
    # Where the installed apps' own interface runs from (they carry it inside the app, so it is not
    # the website). Comma-separated. They use a bearer token, never the browser cookie.
    # tauri.localhost / tauri://localhost are where the Tauri desktop app (Windows / Mac) runs from.
    app_origins: str = (
        "https://localhost,capacitor://localhost,app://interviewmeet,"
        "https://tauri.localhost,http://tauri.localhost,tauri://localhost"
    )
    cookie_secret: SecretStr = SecretStr("dev-only-change-me")
    github_repo: str = "tobioyinlola/Interview"  # where the downloadable apps are published

    openai_api_key: SecretStr = SecretStr("")
    # A deliberate off switch: no call to OpenAI is made even if a key is set, and the server still
    # starts without one (research, answers and OpenAI transcription are unavailable).
    openai_disabled: bool = False
    openai_answer_model: str = "gpt-4.1-mini"
    # Speech to text: "auto" uses Deepgram first and OpenAI behind it (whichever keys are set);
    # "deepgram" or "openai" use only that one.
    stt_provider: str = "auto"
    deepgram_api_key: SecretStr = SecretStr("")
    deepgram_model: str = "nova-3"
    deepgram_language: str = "en"
    deepgram_url: str = "wss://api.deepgram.com/v1/listen"
    deepgram_api_base: str = "https://api.deepgram.com"
    deepgram_endpointing_ms: int = (
        350  # silence that ends a spoken piece (the app then waits a bit)
    )
    openai_stt_model: str = "gpt-4o-transcribe"
    openai_stt_fallback_model: str = "gpt-4o-mini-transcribe"
    openai_research_model: str = "gpt-4.1-mini"
    # The model for background jobs that read or fill in something against a fixed shape (reading a
    # CV, writing form answers, startup research), where code checks the result. Set it to a
    # smaller model ("gpt-4.1-nano") to spend less once the account is known to offer it (it did
    # not on 2026-11-30: "model_not_found"). The default, gpt-4o-mini, is the cheapest model this
    # server has been set up to use before, and costs well under half of gpt-4.1-mini. A model
    # the account cannot use is set aside by itself and the main model is used instead.
    openai_light_model: str = "gpt-4o-mini"

    # Per-user daily caps (enforced from M3).
    cap_stt_seconds_daily: int = 5400
    cap_tokens_daily: int = 500_000
    cap_research_jobs_daily: int = 10

    # Research depth defaults (design doc, open question 4).
    research_site_pages: int = 3
    research_extra_links: int = 3
    # Startups whose own site is read by a model (a call each) per day, and only for regions
    # somebody with startup outreach switched on has chosen. 0 stops it.
    hunt_research_per_day: int = 40
    # Off: no startup directory is read and no startup's site is researched (both use the model).
    # Sending to startups already on the list goes on.
    startup_research_enabled: bool = True
    research_searches: int = 1  # web searches per company brief (each is billed per call)
    research_max_pages: int = 8
    research_budget_seconds: int = 90

    # Page fetching safety limits (design doc: fetcher rules).
    fetch_user_agent: str = "MeetPracticeAssistant/0.1 (+company research for interview practice)"
    fetch_timeout_seconds: float = 10.0
    fetch_max_bytes: int = 2 * 1024 * 1024
    fetch_max_redirects: int = 3
    fetch_host_interval_seconds: float = 1.0
    fetch_cache_hours: int = 24
    source_text_max_chars: int = 20_000

    # Research worker.
    research_concurrency: int = 3
    research_job_timeout_seconds: int = 180
    research_stale_after_seconds: int = 120
    research_prompt_chars: int = 60_000

    # Live audio relay (design doc section 5 and 9).
    stt_sample_rate: int = 24000  # provider's PCM rate; the browser captures at this rate
    audio_token_ttl_seconds: int = 60
    audio_auth_timeout_seconds: float = 5.0
    relay_buffer_seconds: float = 5.0  # max audio held for a stalled upstream
    ws_ping_seconds: float = 15.0
    usage_flush_seconds: float = 5.0

    # Live answers.
    suggest_first_token_timeout_seconds: float = 3.5
    # A hard cap on one outline (the prompt asks for about 130 words, roughly 250 tokens).
    suggest_max_output_tokens: int = 450
    suggest_code_max_output_tokens: int = 1800  # a technical answer holds the code itself
    suggest_code_total_timeout_seconds: float = 60.0
    suggest_total_timeout_seconds: float = 20.0
    suggest_prefilter_min_words: int = 3
    openai_answer_fallback_model: str = "gpt-4o-mini"
    # Technical answers (code, DSA, design) are harder to get right: a stronger model can be named
    # here. Blank: the usual answer model.
    openai_code_model: str = ""
    openai_realtime_protocol: str = "ga"  # "ga" verified live 2026-11-17; "beta" kept as a fallback
    openai_realtime_url: str = "wss://api.openai.com/v1/realtime?intent=transcription"

    # Run the whole live path with scripted fakes (no OpenAI). Refused in production.
    use_fake_providers: bool = False

    # Auth (email-link sign-in).
    login_link_ttl_minutes: int = 15
    login_requests_per_hour: int = 5
    session_ttl_days: int = 30
    # Signed out after this many minutes without a request from the app (0 = never).
    idle_logout_minutes: int = 20

    # Hardening.
    metrics_token: SecretStr = SecretStr("")  # Bearer token for /metrics ("" = open only in local)
    sentry_dsn: str = ""
    # Sign in with Google (OpenID Connect). Both must be set to turn it on. Register this redirect
    # URI in Google Cloud: `{api_public_url}/api/auth/google/callback`.
    # Off: accounts are made with an email and password, or an emailed link. The client may still
    # be set, for connecting Gmail. Google allows only 100 people until it has approved the app.
    google_signin_enabled: bool = False
    google_client_id: str = ""
    google_client_secret: SecretStr = SecretStr("")
    api_public_url: str = "http://localhost:8000"  # the API's own public origin
    # Google's real endpoints. Only a local test with a fake Google may change them.
    google_auth_url: str = "https://accounts.google.com/o/oauth2/v2/auth"
    google_token_url: str = "https://oauth2.googleapis.com/token"  # noqa: S105
    # Dev environments only: print sign-in links in the log instead of emailing them, so a dev
    # deployment works before an email provider exists. Anyone who can read the log can sign in as
    # anyone, so the API refuses to start with this on in production.
    # Shown in email footers and used as the Reply-To, so people can write back. Optional.
    support_email: str = ""
    # Inviting this many friends who start using Auto-Apply earns this many credits.
    referrals_per_reward: int = 5
    referral_reward_credits: int = 50
    # Auto-Apply is free for the first applications of each day in a person's first days, counted
    # from the day they sign up (0 days: free for good). Any other costs a credit, up to a daily
    # ceiling. Packs are "credits:price" pairs in kobo and in US cents.
    # PLANS_ENABLED=false gives everyone their own chosen limit, unpaid.
    plans_enabled: bool = True
    # New people share RoleQuiver in this many places before their free applications start. Only for
    # accounts made in a version of the site or app that can show them how.
    share_to_unlock: bool = True
    shares_to_unlock: int = 3
    free_daily_applications: int = 3
    free_application_days: int = 0
    max_daily_applications: int = 20
    credit_packs_kobo: str = "50:500000,110:1000000,250:2100000"
    credit_packs_usd_cents: str = "50:500,110:1000,250:2100"
    # What people can pay in: naira in Nigeria, dollars elsewhere (Bachs shows a dollar price in the
    # person's own currency when Adaptive Pricing is on in its dashboard).
    pay_currencies: str = "NGN,USD"
    # Empty: nobody can top up yet, and the app says so. A sandbox key (sk_sandbox_...) takes no
    # money and is refused in production, where it would give credits away.
    bachs_secret_key: SecretStr = SecretStr("")
    # The signing secret of the webhook endpoint /api/billing/bachs/webhook.
    bachs_webhook_secret: SecretStr = SecretStr("")
    # How long the admin event log is kept. Older events are deleted when the server starts.
    event_retention_days: int = 180
    # How long usage statistics from the app (screens, time spent, clicks) are kept.
    analytics_retention_days: int = 90
    # Everyone gets one free interview; an admin can add more. ENFORCE_SESSION_CREDITS=false makes
    # every interview free, for testing.
    enforce_session_credits: bool = True
    # Interviews (and the company research for them) are for people an admin switched them on for;
    # everybody else can ask. Off: open to everyone.
    interviews_by_request: bool = True
    # The longest one interview may listen to the other person. 0: only the daily limit.
    interview_max_minutes: int = 45
    # Off: an emailed link or Google only signs in people who already have an account, and everyone
    # else is told to sign up. On: they create one (the old behaviour; the test suite uses it).
    open_link_signup: bool = False
    dev_log_email_links: bool = False
    # most marketing emails in a day (UTC), so they never use up what sign-up emails need: Resend's
    # free plan allows 100 emails a day in all. 0: no limit.
    marketing_daily_cap: int = 80
    resend_api_key: SecretStr = SecretStr("")  # sends the sign-in email
    email_from: str = ""  # e.g. "Meet Practice <login@yourdomain.com>", a Resend-verified domain
    # Signing in with an emailed link instead of a password. Off: a password only (someone without
    # one makes it with "Forgot password").
    email_link_sign_in: bool = False
    # The back office lives at WEB_ORIGIN/<this>. It is never in the website's own code, and only
    # emails to staff carry it. Empty: made from COOKIE_SECRET, so it is never a guessable default.
    admin_path: SecretStr = SecretStr("")
    admin_emails: str = ""  # comma-separated; staff who may sign in to the back office
    staff_session_hours: int = 12  # a back-office sign-in lasts a working day, not weeks
    # Shared with our own web server when it forwards /api over the public internet (EDGE_KEY there
    # too): the visitor's address is then read from what it saw, not from the server in between.
    edge_key: SecretStr = SecretStr("")
    trust_proxy_headers: bool = False  # read the client IP from X-Forwarded-For (behind a proxy)
    rate_limit_per_minute: int = 600  # general /api limit per client
    rate_limit_auth_per_minute: int = 30  # sign-in endpoints, stricter
    rate_limit_contact_per_minute: int = 5  # the public contact form: it emails the team
    rate_limit_analytics_per_minute: int = 60  # usage statistics batches: their own bucket
    max_body_bytes: int = 1_000_000
    max_audio_body_bytes: int = 2 * 1024 * 1024 + 4096  # POST .../segment
    max_cv_body_bytes: int = 5 * 1024 * 1024 + 4096  # POST /api/notes/cv
    rate_limit_upload_per_minute: int = 10  # CV uploads per client: parsing a file costs real CPU
    db_statement_timeout_ms: int = 3000
    db_pool_size: int = 10
    db_max_overflow: int = 10

    # Unit prices for the owner's cost estimate (confirm against OpenAI's pricing page).
    price_stt_per_minute: float = 0.017  # OpenAI transcription
    price_deepgram_per_minute: float = 0.0077  # Deepgram Nova-3 streaming: confirm on their pricing
    price_llm_input_per_million: float = 0.40
    price_llm_output_per_million: float = 1.60

    # Auto-Apply. Everything is off by default. Real submissions need the environment to be
    # production AND the matching flag; development and staging only ever use the fixture adapters.
    autoapply_enabled: bool = False  # the feature flag: routes answer 404 and no job runs
    autoapply_policy_version: str = "2026-12"  # recorded with every authorisation
    autoapply_form_dispatch: bool = False  # kill switch: employer form submissions
    # Which employer-form filler is used: "fixture" (touches nobody) or "browser" (fills in the
    # employer's own application form in a real browser; needs the browser extra and a Chromium).
    autoapply_form_adapter: str = "fixture"
    # The application sites the browser filler may open, comma-separated. Empty: Greenhouse's job
    # boards. Add a site only after its form has been read and filled in a real browser.
    # "*" means any public https application link (the form is still read first, and a human check,
    # a sign-in wall or a question the app cannot answer hands the job back to the person).
    autoapply_form_hosts: str = ""
    # Which job-board systems the browser filler works on (see autoapply/ats.py): empty means the
    # ones seen working (Greenhouse, Ashby, Lever); "all" every known one except those that need an
    # account; or a comma-separated list of system keys.
    autoapply_ats_enabled: str = ""
    autoapply_browser_path: str = ""  # a Chromium to use instead of the one Playwright installed
    autoapply_email_dispatch: bool = False  # kill switch: applications sent from a mailbox
    autoapply_outreach_dispatch: bool = False  # kill switch: hiring outreach from a mailbox
    startup_outreach_enabled: bool = False  # feature flag: startup outreach routes and jobs
    # Add the disclosure block (name, postal address, how to opt out, the EU/UK notice) under each
    # startup note. Off: the note is only what the person wrote. Replies asking to stop are honoured
    # either way. An operator who wants the block back sets STARTUP_OUTREACH_FOOTER=true.
    startup_outreach_footer: bool = False
    startup_outreach_dispatch: bool = False  # kill switch: startup notes from a real mailbox
    # Outside production a real mailbox may only write to AUTOAPPLY_ALLOWED_RECIPIENTS, so a test
    # server can never reach a real startup. Turn this on to say, deliberately, that THIS server may
    # write to real startups (the operator's decision; production does not need it).
    startup_outreach_any_recipient: bool = False
    # Startup outreach also writes to addresses on another domain than the startup's site, and to
    # personal mailboxes (Gmail and the like). Never to no-reply, abuse or privacy addresses, to
    # anyone who asked us to stop, or to places we do not write to at all.
    outreach_any_address: bool = False
    outreach_ignore_fit: bool = False  # write to any researched startup, however weak the match
    autoapply_mailbox_provider: str = "fixture"  # fixture | gmail
    # Let people connect Gmail, Outlook or Yahoo with an app password. Off by default: it makes
    # sending real, so it also needs MAILBOX_ENCRYPTION_KEY and the dispatch switches, like any
    # real mailbox.
    smtp_mailbox_enabled: bool = False
    autoapply_discovery_sources: str = "fixture"  # comma-separated adapter names
    autoapply_reconcile_hours: int = (
        24  # how long an unknown outcome waits before asking the person
    )
    autoapply_claim_timeout_minutes: int = (
        10  # a claim older than this was abandoned by a dead worker
    )
    autoapply_lever_companies: str = ""  # comma-separated Lever company names to read
    autoapply_ashby_boards: str = ""  # comma-separated Ashby board names to read
    autoapply_smartrecruiters_companies: str = ""  # comma-separated SmartRecruiters company ids
    autoapply_recruitee_companies: str = ""  # comma-separated Recruitee subdomains
    autoapply_workable_companies: str = ""  # comma-separated Workable account names
    autoapply_personio_companies: str = ""  # comma-separated Personio subdomains
    autoapply_greenhouse_boards: str = ""  # comma-separated Greenhouse board tokens to read
    # African tech companies' own boards (Nigeria, Kenya, South Africa, ...), read for everyone
    autoapply_africa_boards: bool = True
    # Have a model write each application's cover note (a model call per application). Off: the
    # person's own first email is used, or a short plain note from the verified facts.
    autoapply_ai_cover_note: bool = False
    # Auto-Apply v2: no per-job approval. A question the profile cannot answer is answered by a
    # model from the CV when it is confident; otherwise the role is skipped and reported in the
    # daily digest, never parked waiting for the person.
    autoapply_autonomous: bool = True
    # Before Auto-Apply starts, the few things nearly every form asks must be answered (LinkedIn,
    # where the person can work, when they can start, the salary they want).
    autoapply_require_basics: bool = True
    # What keeps answering forms cheap. The model may be asked this many times a day for each
    # application a person can send that day (one call answers all of a form's questions; some jobs
    # turn out unanswerable), and this many times for everybody together. After that, jobs whose
    # forms need no new answer still go out and the rest wait for tomorrow. 0: no limit.
    autoapply_ai_answers_per_application: int = 2
    autoapply_ai_answers_daily_total: int = 500
    # On: the model is also asked when only optional questions are open. Off: those are answered
    # from what is on file, and by the model only when it is being asked something required anyway.
    autoapply_ai_optional: bool = False
    autoapply_sample_jobs: bool = False  # demo mode: the fixture source offers built-in sample jobs
    autoapply_fixture_jobs_file: str = (
        ""  # JSON list of listings for the fixture source (not production)
    )
    autoapply_allowed_recipients: str = ""  # comma-separated; set outside production to test sends
    # "per_candidate": each person's daily run reads every source itself (the original way).
    # "central": the worker reads each board once for everyone (aa_job_sources) and each person is
    # matched against the stored jobs. Needs BACKGROUND_MODE=worker.
    autoapply_discovery_mode: str = "per_candidate"
    # The weighted fit score (autoapply/fit.py), after every hard requirement has passed. Off until
    # it is calibrated on real profiles: then jobs below REVIEW are skipped and those between REVIEW
    # and AUTO wait for the person.
    # Prepare (tailor the CV, write the note: model calls) at most this many days' worth of
    # applications ahead of sending; other matches wait as 'eligible'. 0 prepares every match.
    autoapply_prepare_ahead: int = 2
    autoapply_fit_scoring: bool = False
    autoapply_fit_weights: str = ""  # e.g. "skills=30,experience=25,role=20,..."
    autoapply_fit_auto: float = 85.0
    autoapply_fit_review: float = 70.0
    discovery_lookback_days: int = 30  # a first run looks back this far through stored jobs
    discovery_max_per_run: int = 3000  # most jobs one person's run looks at
    autoapply_tick_seconds: int = 60  # how often the scheduler looks for work (0 = never)
    # How many people the scheduler works on at once. Each needs a database connection for a moment,
    # so keep this well under DB_POOL_SIZE.
    autoapply_concurrency: int = 6
    # Spread the work: with N shards each person is handled on every Nth pass (a pass is one tick),
    # so a tick stays short however many people there are. 1 = everyone on every pass.
    autoapply_shards: int = 1
    # Where background work runs. "api": inside the API process, as before (the rollback path).
    # "worker": the API only answers requests; `python -m app.workers.main` runs everything in the
    # background through the durable queue, as one separate service.
    background_mode: str = "api"
    # The unified worker. Start small and raise only after measuring (see docs/worker.md).
    worker_max_concurrent_tasks: int = 5
    worker_max_browser_sessions: int = 1
    worker_max_ai_requests: int = 2
    worker_max_document_tasks: int = 1
    worker_max_http_tasks: int = 5
    worker_max_email_tasks: int = 3
    worker_poll_seconds: float = 2.0  # how often an idle worker looks for work (backs off to 15 s)
    worker_lease_seconds: int = 90  # a claim not renewed for this long was abandoned
    worker_aging_seconds: int = 300  # every 5 minutes of waiting moves a task one priority up
    # Heavy work (browser, documents, AI) waits while the worker is short of memory or CPU.
    worker_memory_high_fraction: float = 0.8
    worker_load_high_per_cpu: float = 1.5
    # Priorities by task kind ("kind=number,..."); lower runs first. Empty: the built-in defaults.
    worker_priorities: str = ""
    # A mailbox is read for replies this often, and at most this many per pass.
    mailbox_sync_minutes: int = 5
    mailbox_sync_batch: int = 500
    # Scaling (see docs/scaling.md). A person's job search runs at most this often; a send pass is
    # queued only for people with something due; each tick queues at most this many people per
    # kind of work (the ones waiting longest first), so a large crowd is worked through bit by bit.
    autoapply_prepare_minutes: int = 30
    hunt_pass_minutes: int = 10
    worker_fanout_per_tick: int = 1000
    # Spam and politeness across everyone: one employer site takes at most this many applications a
    # minute from the whole platform; one address hears from the platform's outreach at most once
    # per cooldown, one startup at most this many times a week; a person's email applications are
    # spaced by at least this many seconds.
    autoapply_host_per_minute: int = 20
    # Reading ahead (autoapply/readahead.py): the form of a job somebody will apply to is read
    # before their turn, once for everyone. How many at a time from public definitions and with the
    # browser, how many a minute from one site, and how many browser looks in a day.
    autoapply_readahead: bool = True
    autoapply_readahead_public_per_run: int = 30
    autoapply_readahead_browser_per_run: int = 3
    autoapply_readahead_host_per_minute: int = 10
    autoapply_readahead_browser_daily: int = 1500
    outreach_address_cooldown_days: int = 14
    outreach_startup_weekly_cap: int = 3
    # "Reach a founder" (hunt/intro.py): one free, AI-written introduction to a startup a week. Off:
    # only people startup outreach is switched on for can use it. On: every account can.
    founder_intro_enabled: bool = False
    founder_intro_per_week: int = 1
    founder_intro_drafts_per_week: int = 5  # messages written for one person (each costs a little)
    founder_intro_daily_drafts: int = 1000  # messages written for everyone in a day: a cost ceiling
    autoapply_email_gap_seconds: int = 60
    mailbox_encryption_key: SecretStr = SecretStr("")  # Fernet key; encrypts mailbox tokens
    gmail_client_id: str = ""
    gmail_client_secret: SecretStr = SecretStr("")

    log_level: str = "INFO"

    @model_validator(mode="after")
    def _openai_off(self) -> "Settings":
        if self.openai_disabled:
            self.openai_api_key = SecretStr("")
        return self

    @property
    def office_path(self) -> str:
        """The back office's address, after the website's own: long, random and only for staff."""
        chosen = self.admin_path.get_secret_value().strip("/ ")
        if chosen:
            return chosen
        key = self.cookie_secret.get_secret_value().encode()
        return hmac.new(key, b"back-office", hashlib.sha256).hexdigest()[:32]

    @field_validator("database_url")
    @classmethod
    def _async_driver(cls, v: str) -> str:
        """Platforms hand out plain postgresql:// addresses; the app needs the async driver."""
        for plain in ("postgresql://", "postgres://"):
            if v.startswith(plain):
                return "postgresql+asyncpg://" + v[len(plain) :]
        return v


def stt_price_per_minute(s: "Settings") -> float:
    """What a minute of transcription costs with the provider that is used first."""
    deepgram_first = s.stt_provider == "deepgram" or (
        s.stt_provider == "auto" and bool(s.deepgram_api_key.get_secret_value())
    )
    return s.price_deepgram_per_minute if deepgram_first else s.price_stt_per_minute


def allowed_origins(s: "Settings") -> list[str]:
    """The website and the installed apps' own interface: the only pages that may call the API."""
    return [s.web_origin, *[o.strip() for o in s.app_origins.split(",") if o.strip()]]


@lru_cache
def get_settings() -> Settings:
    return Settings()
