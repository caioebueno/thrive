"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { JournalAction, JournalEntry, JournalPage } from "@/lib/journal";
import { AdCardView, AdPreviewView, Blocks, CheckIcon, MoneySplitView, TrendIcon } from "./Blocks";
import s from "./journal.module.css";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Today in the viewer's time zone, as YYYY-MM-DD. */
function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "Mon" and "Dec 14" for an entry's date. The date has no time zone, so it is read as written. */
function dayParts(iso: string): { weekday: string; date: string } {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const weekday = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
  return { weekday, date: `${MONTHS[m - 1]} ${d}` };
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "1 thing needs you, 1 suggestion" from what is still waiting. */
function forYouLine(actions: JournalAction[]): string {
  const waiting = actions.filter((a) => a.status === "waiting");
  if (waiting.length === 0) return "All answered. Thank you.";
  const urgent = waiting.filter((a) => a.urgent).length;
  const rest = waiting.length - urgent;
  return [urgent && `${plural(urgent, "thing needs", "things need")} you`, rest && plural(rest, "suggestion", "suggestions")].filter(Boolean).join(", ");
}

const ANSWERED: Record<string, string> = { approved: "Approved", skipped: "Skipped", expired: "No longer needed" };

function Action({ action, onAnswered }: { action: JournalAction; onAnswered: (a: JournalAction) => void }) {
  const [busy, setBusy] = useState<"approve" | "skip" | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (action.status !== "waiting") {
    return (
      <div className={s.answered}>
        <span className={s.tickMark}>
          <CheckIcon />
        </span>
        <span className={s.answeredTitle}>{action.title}</span>
        <span className={s.muted}>{ANSWERED[action.status]}</span>
      </div>
    );
  }

  const answer = async (decision: "approve" | "skip") => {
    setBusy(decision);
    setError(null);
    const res = await api<{ action: JournalAction }>(`/v1/journal/actions/${action.id}`, { method: "POST", body: { decision } });
    setBusy(null);
    if (res.ok) onAnswered(res.data.action);
    else if (res.error.code === "already_decided" && "action" in res.error && res.error.action) onAnswered(res.error.action as JournalAction);
    else setError(res.error.message);
  };

  return (
    <div className={s.action}>
      {action.urgent ? (
        <span className={`${s.mark} ${s.markUrgent}`} aria-label="Needs you">
          !
        </span>
      ) : (
        <span className={s.mark} aria-label="Suggestion">
          <TrendIcon />
        </span>
      )}
      <div className={s.actionBody}>
        <span className={s.actionTitle}>{action.title}</span>
        <span className={s.reason}>{action.reason}</span>
        {action.preview?.type === "money_split" && (
          <div style={{ marginTop: 8 }}>
            <MoneySplitView block={action.preview} inAction />
          </div>
        )}
        {action.preview?.type === "ad_card" && <AdCardView block={action.preview} />}
        {action.preview?.type === "ad_preview" && <AdPreviewView block={action.preview} />}
        <div className={s.buttons}>
          <button type="button" className={`${s.b} ${s.bp}`} disabled={busy !== null} onClick={() => answer("approve")}>
            {busy === "approve" && <span className={s.spin} aria-hidden="true" />}
            {action.approve_label}
          </button>
          {action.skip_label && (
            <button type="button" className={`${s.b} ${s.bq}`} disabled={busy !== null} onClick={() => answer("skip")}>
              {action.skip_label}
            </button>
          )}
        </div>
        {error && (
          <span className={s.error} role="alert">
            {error}
          </span>
        )}
      </div>
    </div>
  );
}

function Day({ entry, today, onAnswered }: { entry: JournalEntry; today: string; onAnswered: (a: JournalAction) => void }) {
  const { weekday, date } = dayParts(entry.date);
  return (
    <section className={s.day} aria-labelledby={`t-${entry.id}`}>
      <div className={s.when}>
        {entry.date === today && <span className={s.today}>Today</span>}
        <span className={s.weekday}>{weekday}</span>
        <span className={s.date}>{date}</span>
      </div>
      <div className={s.entry}>
        <div className={s.head}>
          <h2 id={`t-${entry.id}`} className={s.title}>
            {entry.title}
          </h2>
          <p className={s.summary}>{entry.summary}</p>
        </div>
        {entry.for_you.length > 0 && (
          <div className={s.list}>
            <span className={s.label}>For you</span>
            <span className={s.sub}>{forYouLine(entry.for_you)}</span>
            {entry.for_you.map((a) => (
              <Action key={a.id} action={a} onAnswered={onAnswered} />
            ))}
          </div>
        )}
        <Blocks blocks={entry.blocks} />
      </div>
    </section>
  );
}

export function JournalScreen() {
  const [entries, setEntries] = useState<JournalEntry[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [today] = useState(localToday);

  const load = useCallback(async (before: string | null) => {
    const res = await api<JournalPage>(`/v1/journal${before ? `?before=${before}` : ""}`);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setError(null);
    setEntries((prev) => (before && prev ? [...prev, ...res.data.entries] : res.data.entries));
    setNext(res.data.next_before);
  }, []);

  useEffect(() => {
    void load(null);
  }, [load]);

  const answered = (a: JournalAction) =>
    setEntries((prev) => prev?.map((e) => ({ ...e, for_you: e.for_you.map((x) => (x.id === a.id ? a : x)) })) ?? null);

  if (entries === null) {
    return (
      <div className={s.page}>
        {error ? (
          <div className={s.empty} role="alert">
            <p className={s.summary}>{error}</p>
            <div>
              <button type="button" className={`${s.b} ${s.bq}`} onClick={() => void load(null)}>
                Try again
              </button>
            </div>
          </div>
        ) : (
          <p className="sr-only" role="status">
            Loading your journal
          </p>
        )}
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <div className={s.page}>
        <div className={s.empty}>
          <h1 className={s.title}>Your first plan is on its way.</h1>
          <p className={s.summary}>
            We’re learning about your business and writing a first ad plan. It shows up here for you to approve, usually within a day.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={s.page}>
      <h1 className="sr-only">Journal</h1>
      {entries.map((e) => (
        <Day key={e.id} entry={e} today={today} onAnswered={answered} />
      ))}
      {next && (
        <div className={s.more}>
          <button
            type="button"
            className={`${s.b} ${s.bq}`}
            disabled={loadingMore}
            onClick={async () => {
              setLoadingMore(true);
              await load(next);
              setLoadingMore(false);
            }}
          >
            Show earlier days
          </button>
        </div>
      )}
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
