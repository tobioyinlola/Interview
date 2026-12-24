const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");

const config = getDefaultConfig(__dirname);
const web = path.resolve(__dirname, "../frontend/src");
// plain data and rules shared with the website, so the two never disagree
config.watchFolders = [web];

// The website's live-interview code reaches the server through its own api folder. In the app that
// is src/lib/web-client.ts. Its packages come from here, never from the website's node_modules.
const CLIENT = /^(\.\.\/)+api\/(client|session)$/;
config.resolver.resolveRequest = (context, name, platform) => {
  if (!context.originModulePath.startsWith(web + path.sep))
    return context.resolveRequest(context, name, platform);
  if (CLIENT.test(name))
    return { type: "sourceFile", filePath: path.join(__dirname, "src/lib/web-client.ts") };
  if (name.startsWith(".")) return context.resolveRequest(context, name, platform);
  const here = { ...context, originModulePath: path.join(__dirname, "package.json") };
  return context.resolveRequest(here, name, platform);
};
module.exports = config;
