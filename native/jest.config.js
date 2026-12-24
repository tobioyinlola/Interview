module.exports = {
  preset: "jest-expo",
  setupFiles: ["react-native-gesture-handler/jestSetup"],
  roots: [
    "<rootDir>/src",
    "<rootDir>/test",
    "<rootDir>/../frontend/src",
  ],
  // the website's shared files find their packages here, never in the website's own node_modules
  modulePaths: ["<rootDir>/node_modules"],
  testMatch: ["<rootDir>/test/**/*.test.[jt]s?(x)"],
  moduleNameMapper: {
    // the same icons, in the module format jest reads
    "^lucide-react-native/icons/(.*)$": "<rootDir>/node_modules/lucide-react-native/dist/cjs/icons/$1.js",
    // as in metro.config.js: the website's shared code, with this app's connection and packages
    "^(\\.\\./)+api/(client|session)$": "<rootDir>/src/lib/web-client.ts",
    "^zustand$": "<rootDir>/node_modules/zustand",
    "^@/(.*)$": "<rootDir>/src/$1",
    "^@web/(.*)$": "<rootDir>/../frontend/src/$1",
  },
};
