const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");

const config = getDefaultConfig(__dirname);
// plain data and rules shared with the website, so the two never disagree
config.watchFolders = [path.resolve(__dirname, "../frontend/src")];
module.exports = config;
