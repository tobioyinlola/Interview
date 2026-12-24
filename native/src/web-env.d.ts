/** The website reads its settings from import.meta.env. Only its types reach this app. */
interface ImportMeta {
  env: Record<string, string | undefined>;
}
