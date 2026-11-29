// The page cannot resolve names; the app checks where a name points before the employer's page may
// open it (guard.rs). The engine only uses the address-syntax rules of guard.js.
export const promises = { lookup: async () => { throw new Error("not available in the page"); } };
