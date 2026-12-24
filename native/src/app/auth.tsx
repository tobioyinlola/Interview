import { useLocalSearchParams, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";

import { finishMailbox, finishSignIn } from "@/lib/browser";
import { client } from "@/lib/data";
import { Waiting } from "@/ui/kit";

const WHY: Record<string, string> = {
  google_cancelled: "Google sign-in was cancelled.",
  google_unavailable: "Google sign-in isn't available right now.",
  bad_code: "We don't know that referral code. Check it, or sign up without one.",
  mailbox: "Gmail was not connected. Try again.",
  not_registered: "You're not registered yet. Please create an account first.",
};

/** Where the browser hands the person back (interviewmeet://auth) after Google or an emailed
 *  link, or after connecting Gmail. */
export default function Auth() {
  const { code, error, mailbox } = useLocalSearchParams<{
    code?: string;
    error?: string;
    mailbox?: string; // coming back from connecting Gmail
  }>();
  const router = useRouter();
  const started = useRef(false);
  const [failed, setFailed] = useState<Error | null>(null);
  useEffect(() => {
    if (started.current) return;
    started.current = true; // a code works once
    if (Platform.OS === "ios") void Promise.resolve(WebBrowser.dismissBrowser()).catch(() => {});
    if (mailbox && !error) {
      finishMailbox(mailbox)
        .then(() => client.invalidateQueries({ queryKey: ["aa"] }))
        .then(() => client.invalidateQueries({ queryKey: ["hunt"] }))
        .then(() => router.dismissTo("/email"))
        .catch((e: Error) => setFailed(e));
      return;
    }
    if (!code || error) {
      setFailed(new Error(WHY[error ?? ""] ?? "That sign-in didn't work. Please try again."));
      return;
    }
    finishSignIn(code)
      .then(() => client.fetchQuery({ queryKey: ["me"], staleTime: 0 }))
      .then(() => router.replace("/"))
      .catch((e: Error) => setFailed(e));
  }, [code, error, mailbox, router]);
  return (
    <Waiting
      error={failed}
      retry={() => (mailbox === undefined ? router.replace("/") : router.dismissTo("/email"))}
    />
  );
}
