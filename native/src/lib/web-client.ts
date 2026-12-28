import { API_URL, ApiError } from "./api";
import { token } from "./session";

/** What the website's shared live-interview code (frontend/src/audio) expects of its own api folder,
 *  answered by this app: the server's address, and the sign-in as a token. See metro.config.js. */
export { ApiError };
export const API_BASE_URL = API_URL;
/** Live audio goes to the same server. */
export const SOCKET_BASE_URL = API_URL;
export const socketBase = (base: string) => base.replace(/^http/i, "ws");
export const authInit = (init: RequestInit = {}): RequestInit => ({
  ...init,
  credentials: "omit",
  headers: {
    ...(init.headers as Record<string, string>),
    "x-client": "app",
    authorization: `Bearer ${token() ?? ""}`,
  },
});
