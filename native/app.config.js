// The server the API is on. Must be https, except for localhost while developing. Same variable and same fallback as scripts/build-app-ui.js.
const FALLBACK = "https://api.rolequiver.com";
const url = new URL(process.env.INTERVIEWMEET_URL || FALLBACK);
const local = ["localhost", "127.0.0.1"].includes(url.hostname);
if (url.protocol !== "https:" && !(local && url.protocol === "http:"))
  throw new Error("INTERVIEWMEET_URL must be https");

// The website, for the pages the app opens in a browser (terms, privacy).
const SITE = "https://rolequiver.com";

module.exports = {
  expo: {
    name: "RoleQuiver Next",
    slug: "interviewmeet",
    version: process.env.APP_VERSION || "0.1.0",
    scheme: "interviewmeet",
    orientation: "portrait",
    icon: "./assets/icon.png",
    userInterfaceStyle: "light",
    // Its own id, so it installs beside the current app until everything has moved over. Then it
    // takes over com.interviewmeet.app.
    ios: { bundleIdentifier: "com.interviewmeet.next", supportsTablet: true },
    android: {
      package: "com.interviewmeet.next",
      versionCode: Number(process.env.APP_VERSION_CODE || 1),
      // only used by development tools and very old phones
      blockedPermissions: [
        "android.permission.SYSTEM_ALERT_WINDOW",
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.WRITE_EXTERNAL_STORAGE",
      ],
      allowBackup: false, // the sign-in must not travel in a phone backup
      adaptiveIcon: {
        foregroundImage: "./assets/android-foreground.png",
        backgroundColor: "#1A1A1C",
      },
    },
    web: { output: "single" }, // only used to look at screens while developing
    plugins: [
      "./plugins/with-screen-protection", // never remove: see AGENTS.md
      "expo-router",
      "expo-secure-store",
      "expo-localization",
      "expo-web-browser",
      [
        "expo-audio",
        {
          microphonePermission:
            "RoleQuiver listens to your interview to write it down and help you answer. The sound is not kept.",
          enableBackgroundRecording: false,
          enableBackgroundPlayback: false,
        },
      ],
      [
        "expo-splash-screen",
        {
          image: "./assets/splash.png",
          imageWidth: 120,
          backgroundColor: "#F4F4F5", // the same as the app, so it opens without a flash,
        },
      ],
    ],
    experiments: { typedRoutes: false },
    extra: { apiUrl: url.origin, siteUrl: SITE },
  },
};
