import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import type { AAGap } from "../../api/types";
import { Loading } from "../../ui/Loading";
import { GapSheet } from "./GapsCard";
import { useGaps } from "./api";
import { Fail } from "./ui";

/** Where a notification or an email about questions leads: straight to the first one. */
export function QuestionsPage() {
  const navigate = useNavigate();
  const { data, error } = useGaps();
  // the ones it opened with, while the list behind changes
  const [asked, setAsked] = useState<AAGap[] | null>(null);
  if (!asked && data) setAsked(data.questions);
  if (error && !asked) return <Fail error={error} />;
  if (!asked) return <Loading label="Loading your questions" />;
  return (
    <main className="page-reading">
      <h1 className="text-3xl font-semibold tracking-tight">
        Questions from employers
      </h1>
      {asked.length ? (
        <GapSheet
          questions={asked}
          onClose={() => navigate("/dashboard", { replace: true })}
        />
      ) : (
        <div className="card space-y-4">
          <p>All answered. We are applying for you.</p>
          <Link to="/dashboard" className="btn-primary w-fit">
            Go to your jobs
          </Link>
        </div>
      )}
    </main>
  );
}
