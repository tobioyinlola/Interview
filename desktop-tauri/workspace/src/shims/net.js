const V4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
export const isIPv4 = (s) => V4.test(String(s));
export const isIPv6 = (s) => {
  const t = String(s);
  if (!/^[0-9a-fA-F:.]+$/.test(t) || !t.includes(":")) return false;
  try { new URL(`http://[${t}]/`); return true; } catch { return false; }
};
export const isIP = (s) => (isIPv4(s) ? 4 : isIPv6(s) ? 6 : 0);
