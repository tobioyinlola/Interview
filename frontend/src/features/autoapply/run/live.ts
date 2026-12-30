/** One question that gets no answer must not stop the ones after it. */
export const WAIT_MS = 8000;

/** Where the picture is asked for. A new address each time, so no answer is ever an old one kept on
 *  the way. The phone app uses this too. */
export const livePath = (after: number) =>
  `/api/autoapply/run/live?after=${after}&t=${Date.now()}`;
