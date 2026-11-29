export const join = (...parts) => parts.filter(Boolean).join("/");
export const basename = (p) => String(p).split(/[\\/]/).pop();
