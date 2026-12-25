import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { App } from "../../app/App";
import {
  ME,
  UNAUTH,
  mockApi,
  renderApp,
  stubSupportedBrowser,
} from "../../test-utils";

beforeEach(() => stubSupportedBrowser());
afterEach(() => vi.restoreAllMocks());

const STRONG = "correct horse battery!";

const api = (google: boolean, extra: Record<string, () => object> = {}) =>
  mockApi({
    "GET /api/me": () => UNAUTH,
    "GET /api/auth/providers": () => ({ json: { google } }),
    ...extra,
  });

const apiError = (status: number, code: string, message: string) => ({
  status,
  json: { error: { code, message, request_id: "r" } },
});

function captureNavigation() {
  const assign = vi.fn();
  vi.stubGlobal("location", { ...window.location, assign });
  return assign;
}

const typeEmail = async (v = "new@example.com") =>
  userEvent.type(await screen.findByLabelText("Email address"), v);
const password = () => screen.getByLabelText("Password");
const agree = () => screen.getByRole("checkbox", { name: /i agree/i });
const create = () => screen.getByRole("button", { name: "Create account" });

const fullName = () => screen.getByLabelText("Full name");

async function fillSignup() {
  await userEvent.type(
    await screen.findByLabelText("Full name"),
    "Jordan Reyes",
  );
  await typeEmail();
  await userEvent.type(password(), STRONG);
  await userEvent.click(agree());
}

describe("sign up page", () => {
  it("is its own page with its own heading, and links to sign in", async () => {
    api(false);
    renderApp(<App />, "/signup");
    expect(
      await screen.findByRole("heading", { name: "Create your account" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/login",
    );
  });

  it("asks for a password once, and can show it", async () => {
    api(false);
    renderApp(<App />, "/signup");
    await screen.findByLabelText("Email address");
    expect(password()).toHaveAttribute("autocomplete", "new-password");
    expect(screen.queryByLabelText("Confirm password")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Show password" }),
    ).toBeInTheDocument();
  });

  it("puts the terms checkbox directly above the Create account button", async () => {
    api(true);
    renderApp(<App />, "/signup");
    await screen.findByLabelText("Email address");
    const label = agree().closest("label")!;
    expect(label.nextElementSibling).toBe(create());
  });

  it("offers Google first, above everything to fill in", async () => {
    api(true);
    renderApp(<App />, "/signup");
    const google = await screen.findByRole("button", {
      name: /continue with google/i,
    });
    expect(
      google.compareDocumentPosition(screen.getByLabelText("Full name")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      screen.getByText(/By continuing with Google you agree/),
    ).toBeVisible();
  });

  it("names the Terms and Conditions and the Privacy Policy and links them", async () => {
    api(false);
    renderApp(<App />, "/signup");
    await screen.findByLabelText("Email address");
    expect(agree().closest("label")).toHaveTextContent(/partner who knows/i);
    expect(
      screen.getByRole("link", { name: "Terms and Conditions" }),
    ).toHaveAttribute("href", "/terms");
    expect(
      screen.getByRole("link", { name: "Privacy Policy" }),
    ).toHaveAttribute("href", "/privacy");
  });

  it("fills in as you go, and goes to what is missing instead of doing nothing", async () => {
    const calls = api(false);
    renderApp(<App />, "/signup");
    const name = await screen.findByLabelText("Full name");
    const bar = screen.getByRole("progressbar", { name: "Sign-up form" });
    expect(bar).toHaveAttribute("aria-valuenow", "0");
    await userEvent.click(create());
    expect(name).toHaveFocus();
    expect(screen.getByText("Enter your full name.")).toBeVisible();
    await userEvent.type(name, "Jordan Reyes");
    expect(
      screen.getByRole("heading", { name: "Welcome, Jordan" }),
    ).toBeVisible();
    await typeEmail();
    expect(bar).toHaveAttribute("aria-valuenow", "2");
    await userEvent.type(password(), "short");
    await userEvent.click(create());
    expect(password()).toHaveFocus(); // under 8 characters or no symbol
    await userEvent.clear(password());
    await userEvent.type(password(), STRONG);
    await userEvent.click(create());
    expect(agree()).toHaveFocus();
    expect(screen.getByText("Please accept to carry on.")).toBeVisible();
    expect(calls.some((c) => c.key === "POST /api/auth/signup")).toBe(false);
    await userEvent.click(agree());
    expect(bar).toHaveAttribute("aria-valuenow", "4");
  });

  it("catches a slip in the email address", async () => {
    api(false);
    renderApp(<App />, "/signup");
    const box = await screen.findByLabelText("Email address");
    await userEvent.type(box, "ada@gmial.com");
    await userEvent.click(
      screen.getByRole("button", { name: /did you mean ada@gmail.com/i }),
    );
    expect(box).toHaveValue("ada@gmail.com");
    await userEvent.clear(box);
    await userEvent.type(box, "ada@{tab}");
    expect(
      screen.getByText("Enter an email like you@example.com."),
    ).toBeVisible();
  });

  it("sends the email and password, then tells the person to confirm by email", async () => {
    const calls = api(false, {
      "POST /api/auth/signup": () => ({
        status: 202,
        json: { status: "sent" },
      }),
    });
    renderApp(<App />, "/signup");
    await fillSignup();
    await userEvent.click(create());
    expect(
      await screen.findByText(/confirm your address and finish creating/i),
    ).toBeInTheDocument();
    const sent = calls.find((c) => c.key === "POST /api/auth/signup")!;
    expect(sent.body).toEqual({
      email: "new@example.com",
      password: STRONG,
      full_name: "Jordan Reyes",
    });
    expect(sent.headers.get("x-requested-with")).toBe("meet-practice");
  });

  it("shows the server's reason when a password is refused", async () => {
    api(false, {
      "POST /api/auth/signup": () =>
        apiError(422, "weak_password", "That password is too easy to guess."),
    });
    renderApp(<App />, "/signup");
    await fillSignup();
    await userEvent.click(create());
    expect(await screen.findByRole("alert")).toHaveTextContent(/too easy/i);
  });

  it("does not submit with the keyboard when the form is not valid", async () => {
    const calls = api(false);
    renderApp(<App />, "/signup");
    await typeEmail();
    await userEvent.type(password(), "short{enter}");
    expect(calls.some((c) => c.key === "POST /api/auth/signup")).toBe(false);
  });
});

describe("sign up page: full name", () => {
  it("asks for the full name first, with the right autofill", async () => {
    api(false);
    renderApp(<App />, "/signup");
    const field = await screen.findByLabelText("Full name");
    expect(field).toHaveAttribute("autocomplete", "name");
    expect(field).toHaveAttribute("autocapitalize", "words");
    const inputs = screen.getAllByRole("textbox").map((e) => e.id);
    expect(inputs[0]).toBe("full-name"); // before the email address
  });

  it("will not create an account without a real name", async () => {
    const calls = api(false);
    renderApp(<App />, "/signup");
    await typeEmail();
    await userEvent.type(password(), STRONG);
    await userEvent.click(agree());
    await userEvent.click(create()); // no name yet
    await userEvent.type(fullName(), "J");
    await userEvent.click(create()); // one letter is not a full name
    expect(fullName()).toHaveFocus();
    expect(calls.some((c) => c.key === "POST /api/auth/signup")).toBe(false);
  });

  it("sends the name trimmed, and shows the server's message if it is refused", async () => {
    const calls = api(false, {
      "POST /api/auth/signup": () =>
        apiError(
          422,
          "invalid_name",
          "Please enter your full name, using letters only.",
        ),
    });
    renderApp(<App />, "/signup");
    await userEvent.type(
      await screen.findByLabelText("Full name"),
      "  Ada  Lovelace ",
    );
    await typeEmail();
    await userEvent.type(password(), STRONG);
    await userEvent.click(agree());
    await userEvent.click(create());
    expect(await screen.findByRole("alert")).toHaveTextContent(/full name/i);
    expect(
      calls.find((c) => c.key === "POST /api/auth/signup")!.body,
    ).toMatchObject({
      full_name: "Ada  Lovelace",
    });
  });

  it("does not ask for a name when logging in", async () => {
    api(false);
    renderApp(<App />, "/login");
    await screen.findByRole("heading", { name: "Sign in" });
    expect(screen.queryByLabelText("Full name")).toBeNull();
  });
});

describe("password reveal", () => {
  it("shows and hides what was typed", async () => {
    api(false);
    renderApp(<App />, "/signup");
    await screen.findByLabelText("Email address");
    const showPassword = screen.getByRole("button", { name: "Show password" });
    expect(password()).toHaveAttribute("type", "password");
    await userEvent.click(showPassword);
    expect(password()).toHaveAttribute("type", "text");
    expect(
      screen.getByRole("button", { name: "Hide password" }),
    ).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(
      screen.getByRole("button", { name: "Hide password" }),
    );
    expect(password()).toHaveAttribute("type", "password");
  });

  it("is on the log in page too, and does not submit the form when clicked", async () => {
    const calls = api(false);
    renderApp(<App />, "/login");
    await screen.findByLabelText("Email address");
    await userEvent.click(
      screen.getByRole("button", { name: "Show password" }),
    );
    expect(password()).toHaveAttribute("type", "text");
    expect(calls.some((c) => c.key.startsWith("POST"))).toBe(false);
  });
});

describe("log in page", () => {
  it("links to sign up, forgot password and the terms", async () => {
    api(false);
    renderApp(<App />, "/login");
    expect(
      await screen.findByRole("heading", { name: "Sign in" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Get started for free" }),
    ).toHaveAttribute("href", "/signup");
    expect(
      screen.getByRole("link", { name: "Forgot password?" }),
    ).toHaveAttribute("href", "/forgot-password");
    expect(password()).toHaveAttribute("autocomplete", "current-password");
  });

  it("signs in with email and password and goes to the dashboard", async () => {
    let signedIn = false;
    const calls = mockApi({
      "GET /api/me": () => (signedIn ? { json: ME } : UNAUTH),
      "GET /api/auth/providers": () => ({ json: { google: false } }),
      "POST /api/auth/login": () => {
        signedIn = true;
        return { json: ME };
      },
      "GET /api/notes": () => ({
        json: { role: "", content: "", updated_at: null },
      }),
      "GET /api/companies": () => ({ json: [] }),
      "GET /api/sessions": () => ({ json: { items: [], next_cursor: null } }),
    });
    renderApp(<App />, "/login");
    await typeEmail("me@example.com");
    await userEvent.type(password(), "my password here");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(
      await screen.findByRole("heading", { name: /^Hi/ }),
    ).toBeInTheDocument();
    expect(calls.find((c) => c.key === "POST /api/auth/login")!.body).toEqual({
      email: "me@example.com",
      password: "my password here",
    });
  });

  it("shows the server's message for a wrong password", async () => {
    api(false, {
      "POST /api/auth/login": () =>
        apiError(401, "invalid_credentials", "Email or password is incorrect."),
    });
    renderApp(<App />, "/login");
    await typeEmail("me@example.com");
    await userEvent.type(password(), "wrong password");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/incorrect/i);
    expect(
      screen.getByRole("heading", { name: "Sign in" }),
    ).toBeInTheDocument();
  });

  it("still offers an emailed sign-in link, and needs an email address for it", async () => {
    const calls = api(false, {
      "POST /api/auth/request-link": () => ({
        status: 202,
        json: { status: "sent" },
      }),
    });
    renderApp(<App />, "/login");
    const button = await screen.findByRole("button", {
      name: "Email me a sign-in link",
    });
    await userEvent.click(button);
    expect(calls.some((c) => c.key === "POST /api/auth/request-link")).toBe(
      false,
    );
    await typeEmail("me@example.com");
    await userEvent.click(button);
    expect(await screen.findByText(/check your email/i)).toBeInTheDocument();
    expect(
      calls.find((c) => c.key === "POST /api/auth/request-link")!.body,
    ).toEqual({
      email: "me@example.com",
    });
  });

  it.each([
    ["google_failed", /didn't work/i],
    ["google_cancelled", /cancelled/i],
    ["google_unavailable", /isn't available/i],
  ])("explains a failed Google sign-in (%s)", async (code, text) => {
    api(true);
    renderApp(<App />, `/login?error=${code}`);
    expect(await screen.findByRole("alert")).toHaveTextContent(text);
  });

  it("ignores an unknown error code instead of printing it", async () => {
    api(false);
    renderApp(<App />, "/login?error=<script>alert(1)</script>");
    await screen.findByRole("heading", { name: "Sign in" });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("continue with Google", () => {
  it("is offered only when the server has Google configured", async () => {
    api(false);
    const { unmount } = renderApp(<App />, "/login");
    await screen.findByRole("heading", { name: "Sign in" });
    expect(
      screen.queryByRole("button", { name: /continue with google/i }),
    ).toBeNull();
    unmount();
    vi.restoreAllMocks();
    stubSupportedBrowser();
    api(true);
    renderApp(<App />, "/login");
    expect(
      await screen.findByRole("button", { name: /continue with google/i }),
    ).toBeInTheDocument();
  });

  it("sends the browser to the API's Google start address from the login page", async () => {
    api(true);
    const assign = captureNavigation();
    renderApp(<App />, "/login");
    await userEvent.click(
      await screen.findByRole("button", { name: /continue with google/i }),
    );
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign.mock.calls[0][0]).toMatch(
      /\/api\/auth\/google\/start\?mode=signin$/,
    );
  });

  it("goes straight to Google from the sign up page", async () => {
    api(true);
    const assign = captureNavigation();
    renderApp(<App />, "/signup");
    await userEvent.click(
      await screen.findByRole("button", { name: /continue with google/i }),
    );
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign.mock.calls[0][0]).toMatch(/mode=signup/);
  });

  it("comes first on the sign in page too", async () => {
    api(true);
    renderApp(<App />, "/login");
    const google = await screen.findByRole("button", {
      name: /continue with google/i,
    });
    expect(
      google.compareDocumentPosition(screen.getByLabelText("Email address")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("still lets people use email if the provider list cannot be loaded", async () => {
    mockApi({
      "GET /api/me": () => UNAUTH,
      "GET /api/auth/providers": () => ({ status: 500, json: {} }),
    });
    renderApp(<App />, "/login");
    expect(
      await screen.findByRole("button", { name: "Sign in" }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: /continue with google/i }),
    ).toBeNull();
  });
});

describe("forgot and reset password", () => {
  it("asks for an email and answers the same for every address", async () => {
    const calls = api(false, {
      "POST /api/auth/request-reset": () => ({
        status: 202,
        json: { status: "sent" },
      }),
    });
    renderApp(<App />, "/forgot-password");
    await typeEmail("me@example.com");
    await userEvent.click(
      screen.getByRole("button", { name: "Send reset link" }),
    );
    expect(
      await screen.findByText(/if that address has an account/i),
    ).toBeInTheDocument();
    expect(
      calls.find((c) => c.key === "POST /api/auth/request-reset")!.body,
    ).toEqual({
      email: "me@example.com",
    });
  });

  it("sets a new password with the emailed link and signs the person in", async () => {
    let signedIn = false;
    const calls = mockApi({
      "GET /api/me": () => (signedIn ? { json: ME } : UNAUTH),
      "POST /api/auth/reset-password": () => {
        signedIn = true;
        return { json: ME };
      },
      "GET /api/notes": () => ({
        json: { role: "", content: "", updated_at: null },
      }),
      "GET /api/companies": () => ({ json: [] }),
      "GET /api/sessions": () => ({ json: { items: [], next_cursor: null } }),
    });
    renderApp(<App />, "/reset-password?token=abcdefghijklmnop");
    const save = await screen.findByRole("button", {
      name: "Save new password",
    });
    expect(save).toBeDisabled();
    await userEvent.type(screen.getByLabelText("New password"), STRONG);
    await userEvent.type(
      screen.getByLabelText("Confirm new password"),
      STRONG + "x",
    );
    expect(save).toBeDisabled();
    expect(screen.getByText("The passwords don't match.")).toBeInTheDocument();
    await userEvent.type(
      screen.getByLabelText("Confirm new password"),
      "{backspace}",
    );
    await userEvent.click(save);
    expect(
      await screen.findByRole("heading", { name: /^Hi/ }),
    ).toBeInTheDocument();
    expect(
      calls.find((c) => c.key === "POST /api/auth/reset-password")!.body,
    ).toEqual({
      token: "abcdefghijklmnop",
      password: STRONG,
    });
  });

  it("shows the reason when the new password is refused, and lets the person try again", async () => {
    api(false, {
      "POST /api/auth/reset-password": () =>
        apiError(422, "weak_password", "That password is too easy to guess."),
    });
    renderApp(<App />, "/reset-password?token=abcdefghijklmnop");
    await userEvent.type(
      await screen.findByLabelText("New password"),
      "password123!",
    );
    await userEvent.type(
      screen.getByLabelText("Confirm new password"),
      "password123!",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Save new password" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(/too easy/i);
    expect(
      screen.getByRole("button", { name: "Save new password" }),
    ).toBeEnabled();
  });

  it("explains a missing, expired or used link and offers a new one", async () => {
    api(false);
    const { unmount } = renderApp(<App />, "/reset-password");
    expect(await screen.findByText(/didn't work/i)).toBeInTheDocument();
    expect(
      within(screen.getByRole("main")).getByRole("link", {
        name: "Request a new reset link",
      }),
    ).toHaveAttribute("href", "/forgot-password");
    unmount();
    vi.restoreAllMocks();
    stubSupportedBrowser();
    api(false, {
      "POST /api/auth/reset-password": () =>
        apiError(
          400,
          "invalid_link",
          "This reset link is invalid or has expired.",
        ),
    });
    renderApp(<App />, "/reset-password?token=abcdefghijklmnop");
    await userEvent.type(await screen.findByLabelText("New password"), STRONG);
    await userEvent.type(screen.getByLabelText("Confirm new password"), STRONG);
    await userEvent.click(
      screen.getByRole("button", { name: "Save new password" }),
    );
    expect(await screen.findByText(/didn't work/i)).toBeInTheDocument();
  });
});

describe("an invite link", () => {
  beforeEach(() => localStorage.clear());

  it("sends the saved invite code with a password sign-up", async () => {
    localStorage.setItem("meet-practice-invite", "abc23xyz");
    const calls = api(false, {
      "POST /api/auth/signup": () => ({
        status: 202,
        json: { status: "sent" },
      }),
    });
    renderApp(<App />, "/signup");
    await userEvent.type(
      await screen.findByLabelText("Full name"),
      "Jordan Reyes",
    );
    await typeEmail("new@example.com");
    await userEvent.type(
      screen.getByLabelText("Password", { exact: true }),
      STRONG,
    );
    await userEvent.click(screen.getByRole("checkbox", { name: /i agree/i }));
    await userEvent.click(
      screen.getByRole("button", { name: "Create account" }),
    );
    await screen.findByText(/confirm your address/i);
    expect(
      calls.find((c) => c.key === "POST /api/auth/signup")!.body,
    ).toMatchObject({
      email: "new@example.com",
      ref: "abc23xyz",
    });
  });

  it("sends a code typed by hand, over one saved from a link", async () => {
    localStorage.setItem("meet-practice-invite", "abc23xyz");
    api(true);
    const assign = captureNavigation();
    renderApp(<App />, "/signup");
    const box = await screen.findByLabelText(/Referral code/);
    expect(box).toHaveValue("abc23xyz");
    await userEvent.clear(box);
    await userEvent.type(box, "FRIEND22");
    await userEvent.click(screen.getByRole("checkbox", { name: /i agree/i }));
    await userEvent.click(
      screen.getByRole("button", { name: /continue with google/i }),
    );
    expect(assign.mock.calls[0][0]).toMatch(/ref=FRIEND22$/);
  });

  it("sends it with Google too", async () => {
    localStorage.setItem("meet-practice-invite", "abc23xyz");
    api(true);
    const assign = captureNavigation();
    renderApp(<App />, "/signup");
    await userEvent.click(
      await screen.findByRole("checkbox", { name: /i agree/i }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: /continue with google/i }),
    );
    expect(assign.mock.calls[0][0]).toMatch(
      /\/api\/auth\/google\/start\?mode=signup&ref=abc23xyz$/,
    );
  });

  it("sends it with an emailed sign-in link too", async () => {
    localStorage.setItem("meet-practice-invite", "abc23xyz");
    const calls = api(false, {
      "POST /api/auth/request-link": () => ({
        status: 202,
        json: { status: "sent" },
      }),
    });
    renderApp(<App />, "/login");
    await typeEmail("me@example.com");
    await userEvent.click(
      await screen.findByRole("button", { name: "Email me a sign-in link" }),
    );
    await screen.findByText(/check your email/i);
    expect(
      calls.find((c) => c.key === "POST /api/auth/request-link")!.body,
    ).toEqual({ email: "me@example.com", ref: "abc23xyz" });
  });

  it("sends nothing extra when there is no invite", async () => {
    const calls = api(false, {
      "POST /api/auth/request-link": () => ({
        status: 202,
        json: { status: "sent" },
      }),
    });
    renderApp(<App />, "/login");
    await typeEmail("me@example.com");
    await userEvent.click(
      await screen.findByRole("button", { name: "Email me a sign-in link" }),
    );
    await screen.findByText(/check your email/i);
    const body = calls.find(
      (c) => c.key === "POST /api/auth/request-link",
    )!.body;
    expect(body).toEqual({ email: "me@example.com" }); // undefined is not sent
  });
});

describe("campaign tags on the link", () => {
  beforeEach(() => localStorage.clear());

  it("are sent with the emailed link request", async () => {
    localStorage.setItem(
      "meet-practice-utm",
      JSON.stringify({ source: "linkedin", campaign: "launch" }),
    );
    const calls = api(false, {
      "POST /api/auth/request-link": () => ({
        status: 202,
        json: { status: "sent" },
      }),
    });
    renderApp(<App />, "/login");
    await typeEmail("me@example.com");
    await userEvent.click(
      await screen.findByRole("button", { name: "Email me a sign-in link" }),
    );
    await screen.findByText(/check your email/i);
    expect(
      calls.find((c) => c.key === "POST /api/auth/request-link")!.body,
    ).toEqual({
      email: "me@example.com",
      utm: { source: "linkedin", campaign: "launch" },
    });
  });

  it("travel with Google too", async () => {
    localStorage.setItem(
      "meet-practice-utm",
      JSON.stringify({ source: "linkedin" }),
    );
    localStorage.setItem("meet-practice-invite", "abc23xyz");
    api(true);
    const assign = captureNavigation();
    renderApp(<App />, "/signup");
    await userEvent.click(
      await screen.findByRole("checkbox", { name: /i agree/i }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: /continue with google/i }),
    );
    const url = new URL(assign.mock.calls[0][0]);
    expect(url.searchParams.get("ref")).toBe("abc23xyz");
    expect(url.searchParams.get("utm_source")).toBe("linkedin");
  });
});

describe("inside an installed app", () => {
  afterEach(() => {
    delete window.interviewMeetDesktop;
    delete window.Capacitor;
  });

  it("opens on sign-in instead of the website's landing page", async () => {
    window.interviewMeetDesktop = {
      isDesktop: true,
      platform: "win32",
      systemAudio: true,
    };
    mockApi({
      "GET /api/me": () => UNAUTH,
      "GET /api/auth/providers": () => ({ json: { google: false } }),
    });
    renderApp(<App />, "/");
    expect(
      await screen.findByRole("heading", { name: "Sign in" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Back to home")).toBeNull();
    // no Log in / Get started tabs at the top: the way to the other page is the link below the form
    expect(
      screen.queryByRole("navigation", { name: "Sign in or get started" }),
    ).toBeNull();
    expect(
      screen.getByRole("link", { name: "Get started for free" }),
    ).toHaveAttribute("href", "/signup");
  });

  it("the phone app does the same", async () => {
    localStorage.setItem("im-welcome-done", "1"); // not a first install
    window.Capacitor = { isNativePlatform: () => true };
    mockApi({
      "GET /api/me": () => UNAUTH,
      "GET /api/auth/providers": () => ({ json: { google: false } }),
    });
    renderApp(<App />, "/");
    expect(
      await screen.findByRole("heading", { name: "Sign in" }),
    ).toBeInTheDocument();
  });

  it("a normal browser still gets the landing page and Back to home", async () => {
    mockApi({
      "GET /api/me": () => UNAUTH,
      "GET /api/auth/providers": () => ({ json: { google: false } }),
    });
    renderApp(<App />, "/login");
    expect(await screen.findByText("Back to home")).toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Sign in or get started" }),
    ).toBeNull();
  });
});

describe("people who are not registered", () => {
  it("are told so, with a link to sign up, when they ask for an emailed link", async () => {
    mockApi({
      "GET /api/me": () => UNAUTH,
      "GET /api/auth/providers": () => ({ json: { google: false } }),
      "POST /api/auth/request-link": () => ({
        status: 404,
        json: {
          error: {
            code: "not_registered",
            message:
              "You're not registered on RoleQuiver yet. Please sign up first.",
          },
        },
      }),
    });
    renderApp(<App />, "/login");
    await userEvent.type(
      await screen.findByLabelText("Email address"),
      "new@example.com",
    );
    await userEvent.click(
      screen.getByRole("button", { name: /email me a sign-in link/i }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/not registered/i);
    expect(
      within(alert).getByRole("link", { name: "Sign up" }),
    ).toHaveAttribute("href", "/signup");
  });

  it("are told so, with a link to sign up, when Google sends them back unregistered", async () => {
    mockApi({
      "GET /api/me": () => UNAUTH,
      "GET /api/auth/providers": () => ({ json: { google: true } }),
    });
    renderApp(<App />, "/login?error=not_registered");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/not registered/i);
    expect(within(alert).getByRole("link", { name: "Sign up" })).toBeVisible();
  });
});

describe("someone who signed in here before", () => {
  const before = (over = {}) =>
    localStorage.setItem(
      "im-last-person",
      JSON.stringify({
        email: "ada@example.com",
        name: "Ada Okoye",
        password: true,
        ...over,
      }),
    );
  const back = (name = "Welcome back, Ada") =>
    screen.findByRole("heading", { name });

  it("is asked for the password alone", async () => {
    before();
    const calls = api(false, {
      "POST /api/auth/login": () =>
        apiError(401, "invalid_credentials", "Email or password is incorrect."),
    });
    renderApp(<App />, "/login");
    expect(await back()).toBeInTheDocument();
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
    expect(screen.queryByLabelText("Email address")).toBeNull();
    await userEvent.type(password(), "my password!{enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(/incorrect/i);
    expect(calls.find((c) => c.key === "POST /api/auth/login")!.body).toEqual({
      email: "ada@example.com",
      password: "my password!",
    });
  });

  it("can say it is not them, and is then forgotten", async () => {
    before();
    api(false);
    renderApp(<App />, "/login");
    await back();
    await userEvent.type(password(), "half typed");
    await userEvent.click(screen.getByRole("button", { name: "Not you?" }));
    expect(await screen.findByLabelText("Email address")).toHaveValue("");
    expect(password()).toHaveValue("");
    expect(localStorage.getItem("im-last-person")).toBeNull();
  });

  it("gets a link instead when their account has no password", async () => {
    before({ password: false });
    const calls = api(true, {
      "POST /api/auth/request-link": () => ({
        status: 202,
        json: { status: "sent" },
      }),
    });
    renderApp(<App />, "/login");
    await back();
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(
      await screen.findByRole("button", { name: /continue with google/i }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Email me a sign-in link" }),
    );
    expect(await screen.findByText(/check your email/i)).toBeInTheDocument();
    expect(
      calls.find((c) => c.key === "POST /api/auth/request-link")!.body,
    ).toMatchObject({ email: "ada@example.com" });
  });

  it("has the address ready when resetting the password", async () => {
    before();
    api(false);
    renderApp(<App />, "/forgot-password");
    expect(await screen.findByLabelText("Email address")).toHaveValue(
      "ada@example.com",
    );
  });

  it("still sees the full sign-up form", async () => {
    before();
    api(false);
    renderApp(<App />, "/signup");
    expect(await screen.findByLabelText("Email address")).toHaveValue("");
  });

  it("is ignored when what was kept cannot be read", async () => {
    localStorage.setItem("im-last-person", "{oops");
    api(false);
    renderApp(<App />, "/login");
    expect(
      await screen.findByRole("heading", { name: "Sign in" }),
    ).toBeInTheDocument();
  });
});
