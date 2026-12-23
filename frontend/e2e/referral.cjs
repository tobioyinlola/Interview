// Real-browser test of referral codes and the wallet page: a friend signs up with a code, a second
// account on the same browser does not count, and the free session runs out as it should.
const { chromium } = require("playwright");
const { skipTour } = require("./helpers.cjs");
const fs = require("fs");
const BASE = "http://localhost:5173";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (cond, msg) => {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
  console.log("•", msg);
};
const links = () =>
  [
    ...fs
      .readFileSync(process.env.API_LOG, "utf8")
      .matchAll(/http:\/\/localhost:5173\/login\/verify\?token=[\w-]+/g),
  ].map((m) => m[0]);
const waitNewLink = async (before) => {
  for (let i = 0; i < 60; i++) {
    const all = links();
    if (all.length > before) return all[all.length - 1];
    await sleep(100);
  }
  throw new Error("no sign-in link");
};
const signOut = async (page) => {
  await page.getByRole("button", { name: "Sign out" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Sign out" })
    .click();
};
const stamp = Date.now();
const SHOTS = process.env.E2E_SHOTS || "/tmp";
const snap = async (page, name) => {
  await sleep(500);
  await page.screenshot({
    path: `${SHOTS}/referral-${name}.png`,
    fullPage: true,
  });
};

(async () => {
  const browser = await chromium.launch();
  const ctx = async () =>
    (
      await browser.newContext({ viewport: { width: 1280, height: 900 } })
    ).newPage();

  // A signs in and finds their invite link
  const a = await ctx();
  await a.goto(BASE + "/login");
  await a.getByLabel("Email address").fill(`owner${stamp}@example.com`);
  const before = links().length;
  await a.getByRole("button", { name: "Email me a sign-in link" }).click();
  await a.goto(await waitNewLink(before));
  await a.getByRole("button", { name: "Skip for now" }).click();
  await a.waitForURL("**/dashboard");
  await skipTour(a);
  await a
    .getByRole("region", { name: "Your sessions" })
    .getByText(/1\s+session available/)
    .waitFor();
  ok(true, "a new account starts with one free session on the dashboard");
  await a.getByRole("link", { name: "Invite friends" }).first().click();
  await a.getByRole("heading", { name: "Invite friends" }).waitFor();
  const code = await a.getByText(/^[A-Z0-9]{8}$/).innerText();
  ok(true, "the page shows a referral code: " + code);
  await snap(a, "1-new-account");

  const fill = async (f, name, email, ref) => {
    await f.goto(BASE + "/signup");
    await f.getByLabel("Full name").fill(name);
    await f.getByLabel("Email address").fill(email);
    await f
      .getByLabel("Password", { exact: true })
      .fill("correct horse battery!");
    await f
      .getByLabel("Confirm password", { exact: true })
      .fill("correct horse battery!");
    await f.getByLabel(/Referral code/).fill(ref);
    await f.getByRole("checkbox", { name: /i agree/i }).check();
    await f.getByRole("button", { name: "Create account" }).click();
  };

  // a friend signs up with it, after getting it wrong once
  const f = await ctx();
  await fill(f, "Friend One", `friend1-${stamp}@example.com`, "WRONG234");
  await f.getByRole("alert").waitFor();
  ok(true, "a code nobody has is refused");
  await f.getByLabel(/Referral code/).fill(code);
  const n = links().length;
  await f.getByRole("button", { name: "Create account" }).click();
  await f.getByText(/confirm your address/i).waitFor();
  await f.goto(await waitNewLink(n));
  await f.waitForURL("**/onboarding");
  await f.close();
  await a.reload();
  await a.getByText(/1 friend signed up but hasn't switched on/).waitFor();
  await a.getByText("0 of 5 friends").waitFor();
  ok(true, "signing up is not enough: the friend is waiting to be counted");
  await snap(a, "2-friend-waiting");

  // the same person, on their own browser, with a second email: it does not count
  await signOut(a);
  await a.getByRole("heading", { name: "Sign in" }).waitFor();
  const m = links().length;
  await fill(a, "Second Address", `second-${stamp}@example.org`, code);
  await a.getByText(/confirm your address/i).waitFor();
  await a.goto(await waitNewLink(m));
  await a.waitForURL("**/onboarding");
  await a.getByRole("button", { name: "Skip for now" }).click();
  await a.waitForURL("**/dashboard");
  await skipTour(a);
  await signOut(a);
  await a.getByRole("heading", { name: "Sign in" }).waitFor();
  await a.getByLabel("Email address").fill(`owner${stamp}@example.com`);
  const k = links().length;
  await a.getByRole("button", { name: "Email me a sign-in link" }).click();
  await a.goto(await waitNewLink(k));
  await a.waitForURL("**/dashboard");
  await a.goto(BASE + "/referrals");
  await a.getByText(/1 sign-up didn't count/).waitFor();
  ok(true, "a second email on the inviter's own browser did not count");
  await a.getByText(/1 friend signed up but/).waitFor();
  ok(true, "and the real friend is still there");
  await snap(a, "3-held");

  // the wallet page: free plan, and no paying until payments are set up
  await a.goto(BASE + "/plans");
  await a.getByText("You're on Free").waitFor();
  await a.getByText("₦21,430").waitFor();
  await a.getByText(/Payments open soon/).waitFor();
  ok(true, "the wallet shows the plan and prices");
  await a.setViewportSize({ width: 390, height: 844 });
  await snap(a, "4-plans-phone");
  await a.setViewportSize({ width: 1280, height: 900 });
  await snap(a, "5-plans");

  // use the free session, then the next is refused
  await a.goto(BASE + "/notes");
  await a.fill("#role", "Product Manager");
  await a.setInputFiles('input[type="file"]', __dirname + "/fixtures/cv.pdf");
  await a.getByRole("heading", { name: "cv.pdf" }).waitFor();
  await sleep(2200);
  await a.goto(BASE + "/session/new");
  await a
    .getByRole("option", { name: /No company/ })
    .waitFor({ state: "attached" });
  await a.selectOption("#company", "none");
  await a.getByRole("button", { name: "Start session" }).click();
  await a.getByRole("heading", { name: "Capture" }).waitFor();
  await a.getByRole("button", { name: "End session" }).click();
  ok(true, "the free session started");
  await a.goto(BASE + "/session/new");
  await a.getByText("You have used your free session").waitFor();
  ok(
    await a.getByRole("button", { name: "Start session" }).isDisabled(),
    "a second session cannot be started: payments are coming soon",
  );
  await a.screenshot({
    path: (process.env.E2E_SHOTS || "/tmp") + "/9-no-sessions-left.png",
    fullPage: true,
  });
  await browser.close();
})();
