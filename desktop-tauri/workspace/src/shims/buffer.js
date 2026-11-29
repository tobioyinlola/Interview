// `Buffer.from(base64, "base64")` is the only Buffer use in the shared engine.
export const Buffer = {
  from(text, enc) {
    if (enc !== "base64") throw new Error("only base64 is supported");
    const bin = atob(text);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },
};
