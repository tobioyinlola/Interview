module.exports = {
  preset: "jest-expo",
  setupFiles: ["react-native-gesture-handler/jestSetup"],
  roots: [
    "<rootDir>/src",
    "<rootDir>/test",
    "<rootDir>/../frontend/src/data",
    "<rootDir>/../frontend/src/features/autoapply",
  ],
  testMatch: ["<rootDir>/test/**/*.test.[jt]s?(x)"],
  moduleNameMapper: {
    // the same icons, in the module format jest reads
    "^lucide-react-native/icons/(.*)$": "<rootDir>/node_modules/lucide-react-native/dist/cjs/icons/$1.js",
    "^@/(.*)$": "<rootDir>/src/$1",
    "^@web/(.*)$": "<rootDir>/../frontend/src/$1",
  },
};
