import { Suspense, useEffect } from "react";
import { Navigate, Outlet, Route, Routes } from "react-router-dom";

import { AuthGuard } from "../features/auth/AuthGuard";
import { useMe } from "../api/hooks";
import { BrowserNotice } from "./BrowserNotice";
import { currentEnv, isSupported } from "./browserSupport";
import { doorIsOpen } from "./door";
import { lazyPage, preloadWhenIdle } from "./lazyPage";
import { Layout } from "./Layout";
import { AccessToast } from "../features/startups/AccessToast";
import { EmailsPrompt } from "../features/startups/EmailsPrompt";
import { CookieBanner } from "../features/site/CookieBanner";
import { watchCapture } from "./privacy";
import { VerifiedToast } from "../features/auth/VerifiedToast";
import { Splash } from "../features/splash/Splash";
import { Welcome, welcomeSeen } from "../features/phone/Welcome";
import { PhoneLayout } from "../features/phone/PhoneLayout";
import { NativeLinks } from "./NativeLinks";
import { Analytics } from "../analytics/Analytics";
import { OfflineBanner } from "./OfflineBanner";
import { confirmReady } from "./liveUpdate";
import { isMobileApp, isNativeApp } from "./native";
import { Loading } from "../ui/Loading";

const SettingsPage = lazyPage(
  () => import("../features/account/SettingsPage"),
  "SettingsPage",
);
const ForgotPasswordPage = lazyPage(
  () => import("../features/auth/ForgotPasswordPage"),
  "ForgotPasswordPage",
);
const ResetPasswordPage = lazyPage(
  () => import("../features/auth/ResetPasswordPage"),
  "ResetPasswordPage",
);
const SignInForm = lazyPage(
  () => import("../features/auth/SignInForm"),
  "SignInForm",
);
const SignUpForm = lazyPage(
  () => import("../features/auth/SignUpForm"),
  "SignUpForm",
);
const VerifyPage = lazyPage(
  () => import("../features/auth/VerifyPage"),
  "VerifyPage",
);
const CompaniesPage = lazyPage(
  () => import("../features/companies/CompaniesPage"),
  "CompaniesPage",
);
const CompanyPage = lazyPage(
  () => import("../features/companies/CompanyPage"),
  "CompanyPage",
);
const ApplicationPage = lazyPage(
  () => import("../features/autoapply/ApplicationPage"),
  "ApplicationPage",
);
const ApplicationsPage = lazyPage(
  () => import("../features/autoapply/ApplicationsPage"),
  "ApplicationsPage",
);
const ApplicationEmailPage = lazyPage(
  () => import("../features/autoapply/ApplicationEmailPage"),
  "ApplicationEmailPage",
);
const AutoApplyPage = lazyPage(
  () => import("../features/autoapply/AutoApplyPage"),
  "AutoApplyPage",
);
const StartupsPage = lazyPage(
  () => import("../features/startups/StartupsPage"),
  "StartupsPage",
);
const SetupPage = lazyPage(
  () => import("../features/autoapply/SetupPage"),
  "SetupPage",
);
const DashboardPage = lazyPage(
  () => import("../features/dashboard/DashboardPage"),
  "DashboardPage",
);
const SessionsPage = lazyPage(
  () => import("../features/session/SessionsPage"),
  "SessionsPage",
);
const OnboardingPage = lazyPage(
  () => import("../features/onboarding/OnboardingPage"),
  "OnboardingPage",
);
const AppReturnPage = lazyPage(
  () => import("../features/auth/AppReturnPage"),
  "AppReturnPage",
);
const CookiesPage = lazyPage(
  () => import("../features/legal/LegalPages"),
  "CookiesPage",
);
const PrivacyPage = lazyPage(
  () => import("../features/legal/LegalPages"),
  "PrivacyPage",
);
const TermsPage = lazyPage(
  () => import("../features/legal/LegalPages"),
  "TermsPage",
);
const AdminRoutes = lazyPage(
  () => import("../features/admin/AdminRoutes"),
  "AdminRoutes",
);
const PhoneHome = lazyPage(
  () => import("../features/phone/PhoneHome"),
  "PhoneHome",
);
const SharePage = lazyPage(
  () => import("../features/referral/SharePage"),
  "SharePage",
);
const SavedPage = lazyPage(
  () => import("../features/home/SavedPage"),
  "SavedPage",
);
const ProfilePage = lazyPage(
  () => import("../features/phone/ProfilePage"),
  "ProfilePage",
);
const BellPage = lazyPage(
  () => import("../features/home/NotificationsPage"),
  "NotificationsPage",
);
const loadLanding = () => import("../features/landing/LandingPage");
const LandingPage = lazyPage(loadLanding, "LandingPage");
const SupportPage = lazyPage(
  () => import("../features/support/SupportPage"),
  "SupportPage",
);
const SupportThreadPage = lazyPage(
  () => import("../features/support/SupportPage"),
  "SupportThreadPage",
);
const ChecksPage = lazyPage(
  () => import("../features/autoapply/ChecksPage"),
  "ChecksPage",
);
const QuestionsPage = lazyPage(
  () => import("../features/autoapply/QuestionsPage"),
  "QuestionsPage",
);
const RunPage = lazyPage(
  () => import("../features/autoapply/run/RunPage"),
  "RunPage",
);
const HelpPage = lazyPage(
  () => import("../features/help/HelpPage"),
  "HelpPage",
);
const ContactPage = lazyPage(
  () => import("../features/contact/ContactPage"),
  "ContactPage",
);
const FoundersPage = lazyPage(
  () => import("../features/founder/FoundersPage"),
  "FoundersPage",
);
const FounderPage = lazyPage(
  () => import("../features/founder/FounderPage"),
  "FounderPage",
);
const PayPage = lazyPage(() => import("../features/plans/PayPage"), "PayPage");
const PlansPage = lazyPage(
  () => import("../features/plans/PlansPage"),
  "PlansPage",
);
const ReferralPage = lazyPage(
  () => import("../features/referral/ReferralPage"),
  "ReferralPage",
);
const PhoneSessionPage = lazyPage(
  () => import("../features/session/PhoneSessionPage"),
  "PhoneSessionPage",
);
const LiveSessionPage = lazyPage(
  () => import("../features/session/LiveSessionPage"),
  "LiveSessionPage",
);
const ReviewPage = lazyPage(
  () => import("../features/session/ReviewPage"),
  "ReviewPage",
);
const SessionSetupPage = lazyPage(
  () => import("../features/session/SessionSetupPage"),
  "SessionSetupPage",
);

/** The landing page is for signed-out visitors; signed-in users go straight to the dashboard. */
function Home() {
  // Fetched while we find out who is here, so it is ready the moment it is needed.
  useEffect(() => {
    if (!isNativeApp()) void loadLanding();
  }, []);
  const { data: me, isPending } = useMe();
  if (doorIsOpen()) return <Navigate to="/admin" replace />;
  if (isPending) return <Loading full label="Opening RoleQuiver" />;
  if (me) return <Navigate to="/dashboard" replace />;
  // The installed apps are not a website: they open straight on sign-in, not the marketing page.
  if (isMobileApp() && !welcomeSeen())
    return <Navigate to="/welcome" replace />;
  return isNativeApp() ? <Navigate to="/login" replace /> : <LandingPage />;
}

/** A live interview needs desktop Chromium (tab audio capture) or an installed app. Everything else
 *  works in any browser, a phone's included. */
function LiveInterview() {
  if (isSupported(currentEnv()) || isMobileApp()) return <Outlet />;
  return <BrowserNotice />;
}

/** The app's frame. Once it is up, the pages people open most are fetched quietly behind it. */
function Frame() {
  useEffect(
    () =>
      preloadWhenIdle([
        isMobileApp() ? PhoneHome : DashboardPage,
        AutoApplyPage,
        ApplicationsPage,
        ApplicationPage,
        StartupsPage,
        SettingsPage,
      ]),
    [],
  );
  return isMobileApp() ? <PhoneLayout /> : <Layout />;
}

export function App() {
  // a new copy of the interface that gets this far is a good one; without this the phone app goes
  // back to the last good copy (see liveUpdate.ts)
  useEffect(() => watchCapture(), []); // iPhone: hide private screens while recorded or mirrored
  useEffect(() => {
    const t = setTimeout(() => void confirmReady(), 1500);
    return () => clearTimeout(t);
  }, []);
  return (
    <>
      <NativeLinks />
      <Analytics />
      <OfflineBanner />
      <VerifiedToast />
      <AppRoutes />
      <CookieBanner />
      <Splash />
    </>
  );
}

function AppRoutes() {
  return (
    <Suspense fallback={<Loading full label="Loading" />}>
      <Routes>
        <Route path="/" element={<Home />} />
        {/* Pages opened from an email must work in any browser, a phone's included. */}
        <Route path="/login/verify" element={<VerifyPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/welcome" element={<Welcome />} />
        <Route path="/founders" element={<FoundersPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/cookies" element={<CookiesPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/pay" element={<PayPage />} />
        {doorIsOpen() && <Route path="/admin/*" element={<AdminRoutes />} />}
        <Route path="/login" element={<SignInForm />} />
        <Route path="/signup" element={<SignUpForm />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/auth/app" element={<AppReturnPage />} />
        <Route element={<AuthGuard />}>
          <Route path="/onboarding" element={<OnboardingPage />} />
          <Route
            element={
              <>
                <AccessToast />
                <EmailsPrompt />
                <Frame />
              </>
            }
          >
            <Route
              path="/dashboard"
              element={isMobileApp() ? <PhoneHome /> : <DashboardPage />}
            />
            <Route path="/notifications" element={<BellPage />} />
            <Route path="/questions" element={<QuestionsPage />} />
            <Route path="/checks" element={<ChecksPage />} />
            <Route
              path="/needs-you"
              element={<Navigate to="/notifications" replace />}
            />
            <Route path="/share" element={<SharePage />} />
            <Route path="/saved" element={<SavedPage />} />
            <Route path="/me" element={<ProfilePage />} />
            <Route
              path="/notes"
              element={<Navigate to="/settings/cv" replace />}
            />
            <Route path="/companies" element={<CompaniesPage />} />
            <Route path="/companies/:id" element={<CompanyPage />} />
            <Route element={<LiveInterview />}>
              <Route path="/session/new" element={<SessionSetupPage />} />
              <Route
                path="/session/:id"
                element={
                  isMobileApp() ? <PhoneSessionPage /> : <LiveSessionPage />
                }
              />
            </Route>
            <Route path="/sessions" element={<SessionsPage />} />
            <Route path="/sessions/:id" element={<ReviewPage />} />
            <Route path="/auto-apply" element={<AutoApplyPage />} />
            <Route path="/auto-apply/setup" element={<SetupPage />} />
            <Route
              path="/auto-apply/applications"
              element={<ApplicationsPage />}
            />
            <Route
              path="/auto-apply/applications/:id"
              element={<ApplicationPage />}
            />
            <Route path="/auto-apply/run" element={<RunPage />} />
            <Route
              path="/auto-apply/email"
              element={<ApplicationEmailPage />}
            />
            <Route path="/founder" element={<FounderPage />} />
            <Route path="/startups" element={<StartupsPage />} />
            <Route
              path="/auto-apply/startups"
              element={<Navigate to="/startups" replace />}
            />
            <Route path="/plans" element={<PlansPage />} />
            <Route path="/referrals" element={<ReferralPage />} />
            <Route path="/help" element={<HelpPage />} />
            <Route path="/support" element={<SupportPage />} />
            <Route path="/support/:id" element={<SupportThreadPage />} />
            <Route
              path="/settings"
              element={<Navigate to="/settings/profile" replace />}
            />
            <Route path="/settings/:tab" element={<SettingsPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
