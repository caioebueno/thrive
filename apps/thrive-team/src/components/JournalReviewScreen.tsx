"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { KIND_LABEL, dayParts, waitingFor, type ReviewEntry } from "@/lib/journal";
import { useTeam } from "@/lib/useTeam";
import { AlertCircle } from "./icons";
import { TopBar } from "./TopBar";
import r from "./journal/review.module.css";
import s from "./team.module.css";

type Tab = "draft" | "held";

/** Journal to review: every company's entries waiting for the team's yes, first plans whose owner waits first. */
export function JournalReviewScreen() {
  const router = useRouter();
  const me = useTeam();
  const [tab, setTab] = useState<Tab>("draft");
  const [entries, setEntries] = useState<ReviewEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!me) return;
    setEntries(null);
    api<{ entries: ReviewEntry[] }>(`/v1/team/journal?status=${tab}`).then((res) => {
      if (res.ok) {
        setEntries(res.data.entries);
        setError(null);
      } else setError(res.error.message);
    });
  }, [me, tab]);

  if (!me) return null;

  return (
    <div className={s.page}>
      <TopBar email={me.email} environment={me.environment} />
      <main className={s.main}>
        <div className={s.pageHead}>
          <h1 className={`serif ${s.pageTitle}`}>Journal to review</h1>
        </div>
        <div className={s.chips} role="group" aria-label="Show">
          {(
            [
              ["draft", "To review"],
              ["held", "Held"],
            ] as const
          ).map(([key, label]) => (
            <button key={key} type="button" className={s.chip} aria-pressed={tab === key} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
        </div>

        {error ? (
          <p className={s.error} role="alert">
            <AlertCircle /> {error}
          </p>
        ) : (
          <div className={s.scroll} aria-busy={entries === null}>
            <table className={s.table}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "40%" }}>Company</th>
                  <th scope="col" style={{ width: "30%" }}>Entry</th>
                  <th scope="col">{tab === "held" ? "Held because" : "Waiting"}</th>
                </tr>
              </thead>
              <tbody>
                {(entries ?? []).map((e) => {
                  const href = `/journal/${encodeURIComponent(e.id)}`;
                  const { weekday, date } = dayParts(e.date);
                  return (
                    <tr key={e.id} className={s.rowLink} onClick={() => router.push(href)}>
                      <td>
                        <Link href={href} className={s.rowName}>
                          {e.company.name}
                        </Link>
                        {e.owner_waiting && <span className={r.waiting}>Owner is waiting</span>}
                      </td>
                      <td>
                        <span className={r.kindCell}>
                          <span className={`${r.pill} ${e.kind === "first_plan" ? r.pillFirst : ""}`}>{KIND_LABEL[e.kind]}</span>
                          <span className={s.muted}>
                            {weekday}, {date}
                          </span>
                        </span>
                      </td>
                      <td className={tab === "held" ? s.muted : undefined}>{tab === "held" ? (e.hold_note ?? "No note") : waitingFor(e.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {entries?.length === 0 && <p className={s.empty}>{tab === "held" ? "Nothing is held." : "Nothing to review. Owners have everything."}</p>}
          </div>
        )}
      </main>
    </div>
  );
}
