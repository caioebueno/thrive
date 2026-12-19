"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { dateTime, usd } from "@/lib/format";
import { AGENTS, agent, elapsed, involves, linePath, nodeState, PLANNERS, recipients, REVIEWERS, STEPS, type NodeState } from "@/lib/planRun";
import type { PlanRunDetail, PlanRunMessage } from "@/lib/types";
import { useTeam } from "@/lib/useTeam";
import { AlertCircle, ArrowRight, ChevronLeft, Database, Globe } from "./icons";
import { TopBar } from "./TopBar";
import s from "./planRun.module.css";
import t from "./team.module.css";

/** How often the screen asks for news while the run is live. */
const POLL_MS = 3000;

const STOP_REASON: Record<string, string> = {
  not_configured: "The AI key isn't set on the server.",
  no_business: "This owner hasn't told us about a business yet.",
  no_plans: "No planner could write a plan.",
  no_scores: "No reviewer could score the plans.",
  cost_cap: "It reached its spending cap.",
  failed: "Something went wrong on our side.",
};

/**
 * One run of the ad-plan agents, as it happens. The page follows the run: the map shows who is working and who
 * talks to whom, and the messages below are grouped by step, newest step first. Read only.
 */
export function PlanRunScreen({ id }: { id: string }) {
  const router = useRouter();
  const me = useTeam();
  const email = me?.email ?? null;
  const [run, setRun] = useState<PlanRunDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await api<PlanRunDetail>(`/v1/team/plan-runs/${encodeURIComponent(id)}`);
    if (res.ok) {
      setRun(res.data);
      setError(null);
    } else if (res.error.code === "not_signed_in") router.replace("/login?error=not_signed_in");
    else setError(res.error.message);
  }, [id, router]);

  useEffect(() => {
    if (email) void load();
  }, [email, load]);

  const live = run?.status === "queued" || run?.status === "running";
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [live, load]);

  if (!email) return null;

  return (
    <div className={t.page}>
      <TopBar email={email} environment={me?.environment} />
      <div className={s.wrap}>
        <div className={s.crumbRow}>
          <Link href={run ? `/companies/${encodeURIComponent(run.company.user_id)}#agent-runs` : "/companies"} className={t.back}>
            <ChevronLeft />
            {run?.company.name ?? "Companies"}
          </Link>
          {run && (
            <span className={s.meta}>
              Ad plan run · Started {dateTime(run.started_at ?? run.created_at)}
              {run.cost_usd != null && ` · ${usd(run.cost_usd)}${live ? " so far" : ""}`}
            </span>
          )}
        </div>
        {error && (
          <p className={t.error} role="alert">
            <AlertCircle /> {error}
          </p>
        )}
        {run && <Run run={run} live={live} />}
      </div>
    </div>
  );
}

function Run({ run, live }: { run: PlanRunDetail; live: boolean }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [lit, setLit] = useState<string | null>(null);
  const step = Math.min(5, Math.max(1, run.step));
  const states = useMemo(() => new Map(AGENTS.map((a) => [a.id, nodeState(run, a.id)])), [run]);
  const litMsg = run.messages.find((m) => m.id === lit) ?? null;
  const shown = picked ? run.messages.filter((m) => involves(m, picked)) : run.messages;

  const title = run.status === "queued" ? "Starting…" : run.status === "failed" ? `Stopped at step ${step}` : run.status === "done" ? "Approved" : run.status === "waiting_owner" ? "Entry in Journal to review" : STEPS[step - 1]!.title;

  return (
    <>
      <header className={s.head}>
        <div className={s.titleRow}>
          <h1 className={`serif ${s.title}`}>
            {run.status === "running" || run.status === "waiting_owner" ? `${step}. ` : ""}
            {title}
          </h1>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 16 }}>
            {run.result?.journal_entry_id && (
              <Link href={`/journal/${encodeURIComponent(run.result.journal_entry_id)}`} className={t.greenLink}>
                Open the entry
              </Link>
            )}
            <Status run={run} />
          </span>
        </div>
        <ol className={s.steps} aria-label="Steps">
          {STEPS.map((x, i) => {
            const n = i + 1;
            const at = run.status === "done" || n < step ? "past" : n === step && run.status !== "queued" ? "now" : "later";
            return (
              <li key={x.short} data-at={at} aria-current={at === "now" ? "step" : undefined}>
                <span className={s.bar} />
                {n}. {x.short}
              </li>
            );
          })}
        </ol>
        {run.status === "failed" && (
          <p className={s.error} role="status">
            <AlertCircle /> The run stopped. {STOP_REASON[run.error ?? "failed"] ?? STOP_REASON.failed}
          </p>
        )}
      </header>

      <AgentMap run={run} live={live} states={states} picked={picked} litMsg={litMsg} onPick={(a) => { setPicked(picked === a ? null : a); setLit(null); }} />

      <section className={s.feed} aria-labelledby="feed-title">
        <div className={s.feedHead}>
          <h2 id="feed-title" className={`serif ${s.feedTitle}`}>
            {picked ? `Messages with ${agent(picked).name}` : "Messages"}
          </h2>
          {picked && (
            <button type="button" className={s.textBtn} onClick={() => setPicked(null)}>
              Show everyone
            </button>
          )}
        </div>
        {run.messages.length === 0 && <p className={s.none}>No messages yet. They show here as the agents work.</p>}
        {[5, 4, 3, 2, 1]
          .filter((n) => n <= step)
          .map((n) => {
            const msgs = shown.filter((m) => m.step === n).reverse();
            if (picked && !msgs.length) return null;
            if (!run.messages.length) return null;
            const now = n === step && live;
            return (
              <section key={n} className={s.group} data-now={now} aria-label={`Step ${n}`}>
                <div className={s.groupHead}>
                  <span className={s.groupNum}>{n}</span>
                  <h3 className={s.groupTitle}>{STEPS[n - 1]!.short}</h3>
                  <span className={s.groupRule} />
                  <span className={s.groupMeta}>{now ? "Now" : `${msgs.length} ${msgs.length === 1 ? "message" : "messages"}`}</span>
                </div>
                {msgs.map((m) => (
                  <Message key={m.id} m={m} start={run.started_at ?? run.created_at} on={lit === m.id} onPick={() => setLit(lit === m.id ? null : m.id)} />
                ))}
                {!msgs.length && <p className={s.none}>No messages in this step yet.</p>}
              </section>
            );
          })}
      </section>
    </>
  );
}

function Status({ run }: { run: PlanRunDetail }) {
  const [kind, text] =
    run.status === "running" || run.status === "queued"
      ? ["live", "Live"]
      : run.status === "waiting_owner"
        ? ["owner", "Waiting for review"]
        : run.status === "done"
          ? ["done", "Approved"]
          : ["stopped", "Stopped"];
  return (
    <span className={s.state} data-kind={kind} role="status">
      <span className={s.stateDot} />
      {text}
    </span>
  );
}

const STATUS_TEXT: Partial<Record<NodeState, string>> = { stopped: "Stopped", needs_owner: "Needs to approve" };

function AgentMap({
  run,
  live,
  states,
  picked,
  litMsg,
  onPick,
}: {
  run: PlanRunDetail;
  live: boolean;
  states: Map<string, NodeState>;
  picked: string | null;
  litMsg: PlanRunMessage | null;
  onPick: (id: string) => void;
}) {
  const expand = (id: string) => (id === "planners" ? PLANNERS : id === "reviewers" ? REVIEWERS : [id]);
  const hi: string[] | null = litMsg ? [litMsg.from, ...litMsg.to].flatMap(expand) : picked ? [picked] : null;
  const stepMsgs = run.messages.filter((m) => m.step === run.step);

  return (
    <section className={s.mapScroll} aria-label="Agents and their connections">
      <div className={s.map}>
        <svg className={s.lines} width="960" height="720" viewBox="0 0 960 720" aria-hidden="true">
          {AGENTS.filter((a) => a.id !== "coordinator").map((a) => {
            const p = linePath(a);
            const count = run.messages.filter((m) => involves(m, a.id)).length;
            const isLive = live && states.get(a.id) !== "stopped" && (states.get(a.id) === "working" || stepMsgs.some((m) => involves(m, a.id)));
            const on = hi && (hi.includes(a.id) || (picked === "coordinator" && !litMsg));
            let stroke = "#d6d6d1", width = 2, dash = "4 6", cls: string | undefined;
            if (isLive) [stroke, width, dash, cls] = ["#2f7d4f", 3, "8 8", s.flow];
            else if (count) [stroke, dash] = ["#a3a39e", "none"];
            if (hi && on) [stroke, width, dash, cls] = ["#1c1c1c", 3.5, "none", undefined];
            else if (hi) [stroke, cls] = ["#ececea", undefined];
            return <path key={a.id} d={p.d} fill="none" stroke={stroke} strokeWidth={width} strokeDasharray={dash} strokeLinecap="round" className={cls} />;
          })}
          <path d="M100,511 L100,628 M860,511 L860,628 M480,556 L480,628" fill="none" stroke="#c8c8c3" strokeWidth="1.5" strokeDasharray="2 5" strokeLinecap="round" />
        </svg>
        {AGENTS.filter((a) => a.id !== "coordinator").map((a) => {
          const count = run.messages.filter((m) => involves(m, a.id)).length;
          if (!count) return null;
          const p = linePath(a);
          const isLive = live && states.get(a.id) !== "stopped" && (states.get(a.id) === "working" || stepMsgs.some((m) => involves(m, a.id)));
          const on = hi && (hi.includes(a.id) || (picked === "coordinator" && !litMsg));
          const kind = hi ? (on ? "on" : "off") : isLive ? "live" : undefined;
          return (
            <span key={a.id} className={s.count} data-kind={kind} style={{ left: p.lx, top: p.ly }} aria-hidden="true">
              {count}
            </span>
          );
        })}
        {AGENTS.map((a) => {
          const state = states.get(a.id)!;
          const status = state === "working" ? a.doing : STATUS_TEXT[state];
          return (
            <button
              key={a.id}
              type="button"
              className={s.node}
              data-agent={a.id}
              data-state={state}
              data-lit={Boolean(litMsg && hi?.includes(a.id))}
              aria-pressed={picked === a.id}
              style={{ left: a.x, top: a.y }}
              onClick={() => onPick(a.id)}
            >
              <span className={s.dot} />
              <span className={s.nodeText}>
                <span className={s.nodeName}>
                  {a.name}
                  {a.web && (
                    <>
                      <Globe />
                      <span className="sr-only">, can search the web</span>
                    </>
                  )}
                </span>
                {status && <span className={s.nodeStatus}>{status}</span>}
              </span>
            </button>
          );
        })}
        <div className={s.data}>
          <span className={s.dataName}>
            <Database />
            Our data
          </span>
          <span className={s.dataKinds}>
            <span>Profile and facts</span>
            <span>Past ads and results</span>
            <span>Posts and reviews</span>
            <span>Photos and videos</span>
          </span>
          <span className={s.dataNote}>Every agent reads it, for this company only</span>
        </div>
      </div>
    </section>
  );
}

function Message({ m, start, on, onPick }: { m: PlanRunMessage; start: string; on: boolean; onPick: () => void }) {
  const from = agent(m.from);
  const to = recipients(m.to);
  return (
    <button type="button" className={s.card} aria-pressed={on} onClick={onPick}>
      <span className={s.cardHead}>
        <span className={s.av} data-agent={m.from} aria-hidden="true">
          {from.initials}
        </span>
        <span className={s.who}>{from.name}</span>
        <ArrowRight />
        <span className="sr-only">to</span>
        <span className={s.av} data-agent={m.to.length === 1 ? m.to[0] : undefined} aria-hidden="true">
          {to.initials}
        </span>
        <span className={s.who}>{to.name}</span>
        <span className={s.time}>{elapsed(start, m.at)}</span>
      </span>
      <span className={s.cardText}>{m.text}</span>
      {m.attachment && <span className={s.tag}>{m.attachment}</span>}
    </button>
  );
}
