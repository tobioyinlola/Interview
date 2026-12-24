module.exports = {
  preset: "jest-expo",
  roots: [
    "<rootDir>/src",
    "<rootDir>/test",
    "<rootDir>/../frontend/src/data",
    "<rootDir>/../frontend/src/features/autoapply",
  ],
  testMatch: ["<rootDir>/test/**/*.test.[jt]s?(x)"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "^@web/(.*)$": "<rootDir>/../frontend/src/$1",
  },
};
