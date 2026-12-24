/** What can be chosen when starting an interview. Shared with the phone app in native/. */
export type InterviewMode = "mock" | "assisted" | "standard";

export type InterviewKind = "general" | "technical";

export const CODE_LANGUAGES: { id: string; label: string }[] = [
  { id: "python", label: "Python" },
  { id: "javascript", label: "JavaScript" },
  { id: "typescript", label: "TypeScript" },
  { id: "java", label: "Java" },
  { id: "csharp", label: "C#" },
  { id: "cpp", label: "C++" },
  { id: "go", label: "Go" },
  { id: "rust", label: "Rust" },
  { id: "kotlin", label: "Kotlin" },
  { id: "swift", label: "Swift" },
  { id: "php", label: "PHP" },
  { id: "ruby", label: "Ruby" },
  { id: "sql", label: "SQL" },
];

export const TECH_LEVELS: { id: string; label: string }[] = [
  { id: "", label: "From my profile" },
  { id: "junior", label: "Junior" },
  { id: "mid", label: "Mid-level" },
  { id: "senior", label: "Senior" },
  { id: "staff", label: "Staff or principal" },
];

/** The frameworks and tools offered, by group. The ids match the server's list. */
export const FRAMEWORK_GROUPS: {
  group: string;
  items: { id: string; label: string }[];
}[] = [
  {
    group: "Frontend",
    items: [
      { id: "react", label: "React" },
      { id: "nextjs", label: "Next.js" },
      { id: "vue", label: "Vue" },
      { id: "angular", label: "Angular" },
      { id: "svelte", label: "Svelte" },
      { id: "html_css", label: "HTML and CSS" },
    ],
  },
  {
    group: "Backend",
    items: [
      { id: "node", label: "Node.js and Express" },
      { id: "nestjs", label: "NestJS" },
      { id: "django", label: "Django" },
      { id: "fastapi", label: "FastAPI and Flask" },
      { id: "spring", label: "Spring Boot" },
      { id: "dotnet", label: ".NET and ASP.NET Core" },
      { id: "rails", label: "Ruby on Rails" },
      { id: "laravel", label: "Laravel" },
      { id: "graphql", label: "GraphQL" },
    ],
  },
  {
    group: "Mobile",
    items: [
      { id: "react_native", label: "React Native" },
      { id: "flutter", label: "Flutter" },
      { id: "android", label: "Android (Kotlin)" },
      { id: "ios", label: "iOS (SwiftUI)" },
    ],
  },
  {
    group: "Data",
    items: [
      { id: "postgres", label: "PostgreSQL" },
      { id: "mongodb", label: "MongoDB" },
      { id: "redis", label: "Redis" },
      { id: "kafka", label: "Kafka" },
      { id: "spark", label: "Spark and data pipelines" },
      { id: "pandas", label: "Pandas and NumPy" },
      { id: "pytorch", label: "PyTorch and ML" },
    ],
  },
  {
    group: "DevOps and cloud",
    items: [
      { id: "docker", label: "Docker" },
      { id: "kubernetes", label: "Kubernetes" },
      { id: "aws", label: "AWS" },
      { id: "gcp_azure", label: "GCP and Azure" },
      { id: "terraform", label: "Terraform" },
      { id: "cicd", label: "CI/CD" },
    ],
  },
  {
    group: "Quality",
    items: [{ id: "testing", label: "Testing (Jest, pytest, JUnit)" }],
  },
];

export const MAX_STACK = 6;

export const KINDS: { id: InterviewKind; title: string; line: string }[] = [
  {
    id: "general",
    title: "Conversation",
    line: "Behavioural and role questions. Short notes to speak from.",
  },
  {
    id: "technical",
    title: "Technical",
    line: "Coding, data structures and algorithms, SQL, frameworks, debugging, logic and design. Working code, complexity and tests, pitched at your level.",
  },
];

export const MODES: {
  id: InterviewMode;
  title: string;
  line: string;
}[] = [
  {
    id: "mock",
    title: "Mock interview",
    line: "Practice with a friend, mentor or peer who knows the assistant is on. Real-time answers.",
  },
  {
    id: "assisted",
    title: "Authorised live assistance",
    line: "A real interview where the interviewer or organisation has said you may use real-time assistance.",
  },
  {
    id: "standard",
    title: "Standard interview",
    line: "A real interview without real-time answers: transcript, your notes, and feedback afterwards.",
  },
];
