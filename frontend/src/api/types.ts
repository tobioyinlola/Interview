import type { components } from "./schema";

export type Me = components["schemas"]["MeOut"];
export type Billing = components["schemas"]["BillingOut"];
export type Notes = components["schemas"]["NotesOut"];
export type NotesInput = components["schemas"]["NotesIn"];
export type CvUpload = components["schemas"]["CvUploadOut"];
export type OnboardingInput = components["schemas"]["OnboardingIn"];

type S = components["schemas"];
export type CompanyInput = S["CompanyIn"];
export type Company = S["CompanyOut"];
export type CompanySummary = S["CompanySummary"];
export type CompanyDetail = S["CompanyDetailOut"];
export type CompanyCreated = S["CompanyCreatedOut"];
export type ResearchJob = S["JobOut"];
export type Source = S["SourceOut"];
export type Brief = S["BriefContent"];
export type BriefSection = S["BriefSection"];
export type BriefFact = S["BriefFact"];
export type SessionCreated = S["SessionCreateOut"];
export type SessionDetail = S["SessionDetailOut"];
export type Utterance = S["UtteranceOut"];
export type SuggestionRecord = S["SuggestionOut"];
export type SessionSummary = S["SessionSummary"];
export type SessionList = S["SessionListOut"];
export type Score = S["ScoreOut"];
export type Gap = S["GapOut"];
/** One change sent to the brief: no id adds a fact; an id updates, pins or deletes it. (Written by
 *  hand: the generated type marks fields that have server defaults as required.) */
export interface BriefEdit {
  id?: string | null;
  section_key: string;
  text?: string;
  pinned?: boolean;
  delete?: boolean;
}
export type BriefEditResult = S["BriefEditOut"];
export type UsageSummary = S["UsageSummary"];
export type UsageDay = S["UsageDay"];

export type AdminOverview = S["OverviewOut"];
export type AdminEngagement = S["EngagementOut"];
export type AdminUserRow = S["UserRow"];
export type AdminUserList = S["UserListOut"];
export type AdminUserDetail = S["UserDetailOut"];
export type AdminActivity = S["ActivityOut"];
export type AdminReferrals = S["ReferralsOut"];
export type AdminMarketing = S["MarketingOut"];
export type AdminQuality = S["QualityOut"];
export type AdminEmails = S["EmailsOut"];
export type AdminTemplate = S["TemplateInfo"];
export type AdminTemplatePreview = S["TemplatePreview"];

// Auto-Apply
export type AAProfile = S["ProfileOut"];
export type AAProfileIn = S["SearchProfileIn"];
export type AAFacts = S["FactsOut"];
export type AAGap = S["GapQuestionOut"];
export type AAGaps = S["GapsOut"];
export type AALivePicture = S["LivePictureOut"];
export type AAQuickChecks = S["QuickChecksOut"];
export type AAGapsAnswered = S["GapAnswersOut"];
export type AAAnswer = S["AnswerOut"];
export type AADisclosure = S["Disclosure"];
export type AACampaign = S["CampaignOut"];
export type AADashboard = S["DashboardOut"];
export type AAApplication = S["ApplicationOut"];
export type AAApplicationDetail = S["ApplicationDetail"];
export type AAApplicationPage = S["ApplicationPage"];
export type AAInterview = S["InterviewOut"];
export type AARecruiting = S["RecruitingOut"];
export type AAMailbox = S["MailboxOut"];
export type AAMailboxCheck = S["MailboxCheckOut"];
export type AARun = S["RunViewOut"];
export type AAOutreach = S["OutreachOut"];
export type AAPrepared = S["PrepareOut"];
export type AdminAutoApply = S["AutoApplyAdminOut"];
export type AdminForms = S["FormsOut"];
export type AdminLessons = S["LessonsOut"];
export type AdminFormVersion = S["FormVersionRow"];
export type AdminWorker = S["WorkerOut"];
export type AdminJobSources = S["JobSourcesOut"];
export type AdminJobSource = S["JobSourceRow"];
export type AdminJobSourceList = S["JobSourceListOut"];
export type AdminSwitch = S["SwitchOut"];

export type SupportTicket = S["TicketOut"];
export type SupportTicketDetail = S["TicketDetailOut"];
export type SupportMessage = S["MessageOut"];
export type SupportTicketInput = S["TicketIn"];
export type ContactInput = S["ContactIn"];
export type AdminSupportList = S["AdminTicketListOut"];
export type AdminSupportTicket = S["AdminTicketOut"];
export type AdminSupportDetail = S["AdminTicketDetailOut"];

export type AutoRun = S["RunViewOut"];
export type AutoRunEvent = S["RunEventOut"];
export type AutoRunCurrent = S["RunCurrentOut"];

export type TagInfo = S["TagInfo"];
export type TagOut = S["TagOut"];
export type TagsOut = S["TagsOut"];
export type MarketingBuilder = S["BuilderOut"];
export type BuilderField = S["FieldOut"];
export type SegmentOut = S["UserSegmentOut"];
export type SegmentList = S["SegmentListOut"];
export type SegmentPreview = S["SegmentPreviewOut"];
export type EmailCampaignIn = S["MailCampaignIn"];
export type EmailCampaign = S["MailCampaignOut"];
export type EmailCampaigns = S["MailCampaignListOut"];
export type EmailCampaignPreview = S["MailCampaignPreviewOut"];
export type EmailCampaignPerson = S["MailSendOut"];
export type AnnouncementOut = S["AnnouncementOut"];
export type AnnouncementList = S["AnnouncementListOut"];
export type Notice = S["NoticeOut"];
export type Notices = S["NoticesOut"];
/** Rules for a segment: all/any of a few conditions (written by hand: the server accepts any
 *  object and checks it). */
export interface Condition {
  field: string;
  op: string;
  value: string | number | boolean;
}
export interface Rules {
  match: "all" | "any";
  conditions: Condition[];
}
/** What the composer sends (the generated type marks defaulted fields as required). */
export interface AnnouncementDraft {
  title: string;
  body: string;
  kind: string;
  cta_label: string | null;
  cta_url: string | null;
  segment_id: string | null;
  platforms: string[];
  starts_at: string | null;
  ends_at: string | null;
  show_days: number | null;
  dismissible: boolean;
}

export type AAEmail = S["ApplicationEmailOut"];
export type AAEmailPreview = S["ApplicationEmailPreviewOut"];
export type AADeck = S["DeckOut"];
