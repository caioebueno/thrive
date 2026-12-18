"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { KIND_LABEL, dayParts, type ReviewEntry } from "@/lib/journal";
import { useTeam } from "@/lib/useTeam";
import { AlertCircle, ChevronLeft, Spinner } from "./icons";
import { EntryPreview } from "./journal/EntryPreview";
import { TopBar } from "./TopBar";
import r from "./journal/review.module.css";
import s from "./team.module.css";

const STATUS: Record<ReviewEntry["status"], string> = { draft: "Waiting for review", held: "Held", published: "Published" };

/** One entry: on the left as the owner will see it, on the right Publish or Hold. */
export function JournalEntryScreen({ id }: { id: string }) {
  const router = useRouter();
  const me = useTeam();
  const [entry, setEntry] = useState<ReviewEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [holding, setHolding] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"publish" | "hold" | null>(null);

  useEffect(() => {
    if (!me) return;
    api<{ entry: ReviewEntry }>(`/v1/team/journal/${encodeURIComponent(id)}`).then((res) => {
      if (res.ok) setEntry(res.data.entry);
      else setError(res.error.message);
    });
  }, [me, id]);

  const decide = async (path: "publish" | "hold") => {
    setBusy(path);
    setError(null);
    const res = await api<{ entry: ReviewEntry }>(`/v1/team/journal/${encodeURIComponent(id)}/${path}`, {
      method: "POST",
      body: path === "hold" ? { note: note.trim() || undefined } : {},
    });
    setBusy(null);
    if (res.ok) {
      setEntry(res.data.entry);
      setHolding(false);
    } else setError(res.error.message);
  };

  if (!me) return null;

  return (
    <div className={s.page}>
      <TopBar email={me.email} environment={me.environment} />
      <main className={s.main}>
        <Link href="/journal" className={s.back}>
          <ChevronLeft />
          Journal to review
        </Link>
        {error && (
          <p className={s.error} role="alert">
            <AlertCircle /> {error}
          </p>
        )}
        {entry && (
          <>
            <div className={r.head}>
              <div>
                <h1 className={`serif ${r.title}`}>{entry.company.name}</h1>
                <p className={r.sub}>
                  {KIND_LABEL[entry.kind]} · {dayParts(entry.date).weekday}, {dayParts(entry.date).date}
                </p>
              </div>
              <span className={`${r.pill} ${r.status}`}>
                {entry.status === "draft" && <span className={r.dot} />}
                {STATUS[entry.status]}
              </span>
            </div>
            <div className={r.grid}>
              <EntryPreview entry={entry} />
              <aside className={r.side} aria-label="Review">
                {entry.status === "held" && entry.hold_note && (
                  <div className={r.card}>
                    <span className={r.cardTitle}>Held</span>
                    <span>{entry.hold_note}</span>
                  </div>
                )}
                {entry.status === "published" ? (
                  <div className={r.card}>
                    <span className={r.cardTitle}>Published</span>
                    <span className={s.muted}>
                      {dateTime(entry.reviewed_at)} by {entry.reviewed_by}
                    </span>
                  </div>
                ) : holding ? (
                  <div className={r.card}>
                    <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <span className={r.cardTitle}>Why hold it?</span>
                      <textarea className={r.note} value={note} maxLength={500} placeholder="What needs fixing" onChange={(e) => setNote(e.target.value)} />
                    </label>
                    <div className={r.buttons}>
                      <button type="button" className={s.primary} disabled={busy !== null} onClick={() => decide("hold")}>
                        {busy === "hold" && <Spinner />}
                        Hold
                      </button>
                      <button type="button" className={s.secondary} disabled={busy !== null} onClick={() => setHolding(false)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className={r.card}>
                    <div className={r.buttons}>
                      <button type="button" className={s.primary} disabled={busy !== null} onClick={() => decide("publish")}>
                        {busy === "publish" && <Spinner />}
                        Publish
                      </button>
                      {entry.status === "draft" && (
                        <button type="button" className={s.secondary} disabled={busy !== null} onClick={() => setHolding(true)}>
                          Hold
                        </button>
                      )}
                    </div>
                    {entry.owner_waiting && <span className={s.muted}>The owner is waiting on Setting up. Publishing opens the app for them.</span>}
                  </div>
                )}
              </aside>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
