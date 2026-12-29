import { Navigate, Route, Routes } from "react-router-dom";

import { lazyPage } from "../../app/lazyPage";

const SupportAdminPage = lazyPage(
  () => import("./SupportAdminPage"),
  "SupportAdminPage",
);
const StartupsAdminPage = lazyPage(
  () => import("./StartupsAdminPage"),
  "StartupsAdminPage",
);
const StartupListPage = lazyPage(
  () => import("./StartupLists"),
  "StartupListPage",
);
const OpenRolesPage = lazyPage(() => import("./StartupLists"), "OpenRolesPage");
const AutoApplyAdminPage = lazyPage(
  () => import("./AutoApplyAdminPage"),
  "AutoApplyAdminPage",
);
const FormsPage = lazyPage(() => import("./FormsPage"), "FormsPage");
const EngagementPage = lazyPage(
  () => import("./EngagementPage"),
  "EngagementPage",
);
const ActivityPage = lazyPage(() => import("./ActivityPage"), "ActivityPage");
const AdminLayout = lazyPage(() => import("./AdminLayout"), "AdminLayout");
const EmailsAdminPage = lazyPage(
  () => import("./EmailsAdminPage"),
  "EmailsAdminPage",
);
const SegmentsPage = lazyPage(
  () => import("./marketing/SegmentsPage"),
  "SegmentsPage",
);
const NotificationsPage = lazyPage(
  () => import("./marketing/NotificationsPage"),
  "NotificationsPage",
);
const CampaignsPage = lazyPage(
  () => import("./marketing/CampaignsPage"),
  "CampaignsPage",
);
const TagsPage = lazyPage(() => import("./marketing/TagsPage"), "TagsPage");
const MarketingPage = lazyPage(
  () => import("./MarketingPage"),
  "MarketingPage",
);
const OverviewPage = lazyPage(() => import("./OverviewPage"), "OverviewPage");
const QualityPage = lazyPage(() => import("./QualityPage"), "QualityPage");
const ReferralsAdminPage = lazyPage(
  () => import("./ReferralsAdminPage"),
  "ReferralsAdminPage",
);
const StaffLoginPage = lazyPage(
  () => import("./StaffLoginPage"),
  "StaffLoginPage",
);
const StaffVerifyPage = lazyPage(
  () => import("./StaffVerifyPage"),
  "StaffVerifyPage",
);
const UsagePage = lazyPage(() => import("./UsagePage"), "UsagePage");
const UserPage = lazyPage(() => import("./UserPage"), "UserPage");
const UsersPage = lazyPage(() => import("./UsersPage"), "UsersPage");

/** The back office, kept out of the website's own code: it is only loaded at its private address. */
export function AdminRoutes() {
  return (
    <Routes>
      <Route path="login" element={<StaffLoginPage />} />
      <Route path="verify" element={<StaffVerifyPage />} />
      <Route path="/" element={<AdminLayout />}>
        <Route index element={<OverviewPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="users/:id" element={<UserPage />} />
        <Route path="support" element={<SupportAdminPage />} />
        <Route path="support/:id" element={<SupportAdminPage />} />
        <Route path="engagement" element={<EngagementPage />} />
        <Route path="activity" element={<ActivityPage />} />
        <Route path="referrals" element={<ReferralsAdminPage />} />
        <Route path="marketing" element={<MarketingPage />} />
        <Route path="marketing/emails" element={<CampaignsPage />} />
        <Route path="marketing/segments" element={<SegmentsPage />} />
        <Route path="marketing/notifications" element={<NotificationsPage />} />
        <Route path="marketing/tags" element={<TagsPage />} />
        <Route path="quality" element={<QualityPage />} />
        <Route path="emails" element={<EmailsAdminPage />} />
        <Route path="auto-apply" element={<AutoApplyAdminPage />} />
        <Route path="auto-apply/forms" element={<FormsPage />} />
        <Route path="startups" element={<StartupsAdminPage />} />
        <Route path="startups/list" element={<StartupListPage />} />
        <Route path="startups/roles" element={<OpenRolesPage />} />
        <Route path="usage" element={<UsagePage />} />
      </Route>
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  );
}
