import { store } from "./store";

const KEY = "im-recent-searches";

/** What this person searched for lately, newest first. Kept on the phone only. */
export const searches = {
  async list(): Promise<string[]> {
    try {
      return JSON.parse((await store.get(KEY)) ?? "[]") as string[];
    } catch {
      return [];
    }
  },
  async add(text: string) {
    const rest = (await this.list()).filter((x) => x.toLowerCase() !== text.toLowerCase());
    const next = [text, ...rest].slice(0, 8);
    await store.set(KEY, JSON.stringify(next));
    return next;
  },
  clear: () => store.remove(KEY),
};
