"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { ago, HELP_REASON, plural, reachBy, shortDate, STEP, STEP_ORDER } from "@/lib/format";
import type { Company, CompanyList, HelpRequest } from "@/lib/types";
import { useTeam } from "@/lib/useTeam";
import { AlertCircle, Spinner } from "./icons";
import { ResetData } from "./ResetData";
import { TopBar } from "./TopBar";
import s from "./team.module.css";

type Filter = "all" | "help" | "setup" | "done";
type Sort = "attention" | "newest" | "name" | "active";

/** Every owner account, for Thrive staff: where each is in setup and who asked us for help. A row opens the company. */
export function CompaniesScreen() {
  const router = useRouter();
  const me = useTeam();
  const email = me?.email ?? null;
  const admin = me?.role === "admin";
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("attention");
  const [pages, setPages] = useState(1);
  const [rows, setRows] = useState<Company[]>([]);
  const [counts, setCounts] = useState<CompanyList["counts"] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resetNote, setResetNote] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!email) return;
    let live = true;
    setLoading(true);
    const params = new URLSearchParams({ filter, sort, page: String(pages) });
    api<CompanyList>(`/v1/team/companies?${params}`).then((res) => {
      if (!live) return;
      setLoading(false);
      if (res.ok) {
        setRows((prev) => (pages === 1 ? res.data.companies : [...prev, ...res.data.companies]));
        setCounts(res.data.counts);
        setHasMore(res.data.has_more);
        setError(null);
      } else if (res.error.code === "not_signed_in") {
        router.replace("/login?error=not_signed_in");
      } else {
        setError(res.error.message);
      }
    });
    return () => {
      live = false;
    };
  }, [email, filter, sort, pages, router, reload]);

  if (!email) return null;

  // After Mark handled: swap the row's request in place and fix the count, without reloading the list.
  const handled = (userId: string, help: HelpRequest) => {
    setRows((prev) => prev.map((r) => (r.user_id === userId ? { ...r, help, open_help: Math.max(0, r.open_help - 1) } : r)));
    setCounts((c) => (c ? { ...c, help: Math.max(0, c.help - 1) } : c));
  };

  const chips: { key: Filter; label: string; n?: number }[] = [
    { key: "all", label: "All", n: counts?.all },
    { key: "help", label: "Asked for help", n: counts?.help },
    { key: "setup", label: "In setup", n: counts?.setup },
    { key: "done", label: "Setup done", n: counts?.done },
  ];
  const emptyText =
    filter === "help" ? "Nobody is waiting on us. New help requests show up here." : filter === "done" ? "No company has finished setup yet." : filter === "setup" ? "No company is in setup right now." : "No companies yet.";

  return (
    <div className={s.page}>
      <TopBar email={email} environment={me?.environment} />
      <main className={`${s.main} ${s.listPage}`}>
        <div className={`${s.pageHead} ${s.pageHeadRow}`}>
          <div>
            <h1 className={`serif ${s.pageTitle}`}>Companies</h1>
            <p className={s.pageLead}>Every business on Thrive: where it is in setup, who asked us for help, and what we know about it.</p>
          </div>
          {me?.can_reset_data && (
            <ResetData
              environment={me.environment}
              onDone={(n) => {
                setResetNote(`Data cleared. ${n === 1 ? "1 account" : `${n} accounts`} deleted.`);
                setRows([]);
                setPages(1);
                setReload((r) => r + 1);
              }}
            />
          )}
        </div>
        {resetNote && (
          <p className={s.doneNote} role="status">
            {resetNote}
          </p>
        )}

        <div className={s.listTools}>
          <div className={s.chips} role="group" aria-label="Show">
            {chips.map((c) => (
              <button
                key={c.key}
                type="button"
                className={s.chip}
                aria-pressed={filter === c.key}
                onClick={() => {
                  setFilter(c.key);
                  setPages(1);
                }}
              >
                {c.label}
                {c.n !== undefined && ` ${c.n}`}
              </button>
            ))}
          </div>
          <label className={s.sort}>
            Sort:
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as Sort);
                setPages(1);
              }}
            >
              <option value="attention">Needs us first</option>
              <option value="newest">Newest first</option>
              <option value="name">Name</option>
              <option value="active">Last sign-in</option>
            </select>
          </label>
        </div>

        {error ? (
          <p className={s.error} role="alert">
            <AlertCircle /> {error}
          </p>
        ) : (
          <div className={s.scroll} aria-busy={loading}>
            <table className={`${s.table} ${s.companies}`}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "22%" }}>Business</th>
                  <th scope="col" style={{ width: "20%" }}>Setup</th>
                  <th scope="col" style={{ width: "26%" }}>Help</th>
                  <th scope="col" style={{ width: "7%" }} className={s.num}>Places</th>
                  <th scope="col" style={{ width: "14%" }}>Facts</th>
                  <th scope="col" style={{ width: "11%" }}>Last active</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const href = `/companies/${encodeURIComponent(c.user_id)}`;
                  return (
                    <tr key={c.user_id} className={`${s.rowLink} ${s.alignTop}`} onClick={() => router.push(href)}>
                      <td>
                        <Link href={href} className={c.name ? s.rowName : `${s.rowName} ${s.muted}`}>
                          {c.name ?? "No business yet"}
                        </Link>
                        <span className={`${s.sub} ${s.clip}`}>{c.owner_email}</span>
                        <span className={s.sub}>Joined {shortDate(c.signed_up_at)}</span>
                      </td>
                      <td>
                        <SetupBar step={c.step} />
                      </td>
                      <td>
                        <HelpCell c={c} admin={admin} onHandled={handled} />
                      </td>
                      <td className={s.num}>{c.business_id ? c.places_kept : "—"}</td>
                      <td>
                        <FactsBar facts={c.fact_counts} />
                      </td>
                      <td className={s.muted}>{ago(c.last_active_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!loading && rows.length === 0 && <p className={s.empty}>{emptyText}</p>}
          </div>
        )}

        {/* Phone: stacked rows instead of a table. */}
        {!error && (
          <ul className={s.cards} aria-busy={loading}>
            {rows.map((c) => (
              <li key={c.user_id}>
                <Link href={`/companies/${encodeURIComponent(c.user_id)}`} className={s.card}>
                  <span className={c.name ? s.rowName : `${s.rowName} ${s.muted}`}>{c.name ?? "No business yet"}</span>
                  <SetupBar step={c.step} />
                  {c.help && !c.help.handled_at && (
                    <span className={s.helpOpen}>
                      Asked for help: {HELP_REASON[c.help.reason ?? ""] ?? "Help"} · {ago(c.help.created_at)}
                    </span>
                  )}
                  <span className={s.cardMeta}>
                    {[c.owner_email, c.business_id ? plural(c.places_kept, "place") : null, `Active ${ago(c.last_active_at).toLowerCase()}`]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </Link>
              </li>
            ))}
            {!loading && rows.length === 0 && <li className={s.empty}>{emptyText}</li>}
          </ul>
        )}

        <div className={s.listFoot}>
          <span className={s.muted}>{rows.length > 0 && "Click a row to open the company."}</span>
          {hasMore && (
            <button type="button" className={s.secondary} disabled={loading} onClick={() => setPages((p) => p + 1)}>
              {loading && <Spinner />}
              Show more
            </button>
          )}
        </div>
      </main>
    </div>
  );
}

/** Five segments for the five setup steps, and "Step 2 of 5 · Connect Facebook" or "Setup done". */
export function SetupBar({ step }: { step: string }) {
  const ready = step === "ready";
  const at = STEP_ORDER.indexOf(step as (typeof STEP_ORDER)[number]);
  return (
    <span className={s.setup}>
      <span className={s.segs} aria-hidden="true">
        {STEP_ORDER.map((k, i) => (
          <span key={k} className={ready || i < at ? s.segDone : i === at ? s.segNow : undefined} />
        ))}
      </span>
      <span className={ready ? s.setupDone : undefined}>
        {ready ? "Setup done" : at >= 0 ? `Step ${at + 1} of ${STEP_ORDER.length} · ${STEP[step]}` : (STEP[step] ?? step)}
      </span>
    </span>
  );
}

function HelpCell({ c, admin, onHandled }: { c: Company; admin: boolean; onHandled: (userId: string, help: HelpRequest) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const h = c.help;
  if (!h) return <span className={s.muted}>—</span>;
  const reason = HELP_REASON[h.reason ?? ""] ?? "Asked for help";
  if (h.handled_at) {
    return (
      <span className={s.muted}>
        Handled {shortDate(h.handled_at)} · {reason}
      </span>
    );
  }
  const markHandled = async (e: React.MouseEvent) => {
    // The row opens the company; this button shouldn't.
    e.stopPropagation();
    setBusy(true);
    setErr(null);
    const res = await api<{ help: HelpRequest }>(
      `/v1/team/companies/${encodeURIComponent(c.user_id)}/help/${encodeURIComponent(h.id)}/handled`,
      { method: "POST" },
    );
    setBusy(false);
    if (res.ok) onHandled(c.user_id, res.data.help);
    else setErr(res.error.message);
  };
  return (
    <span className={s.help}>
      <span className={s.helpOpen}>Asked for help · {reason}</span>
      <span className={s.muted}>
        {ago(h.created_at)}
        {h.name ? ` · ${h.name}` : ""} · {reachBy(h.channel, h.contact)}
      </span>
      {c.open_help > 1 && <span className={s.muted}>{c.open_help - 1} more open on the company page</span>}
      {admin && (
        <button type="button" className={s.textBtn} disabled={busy} onClick={markHandled}>
          {busy && <Spinner />}
          Mark handled
        </button>
      )}
      {err && (
        <span className={s.bad} role="alert">
          {err}
        </span>
      )}
    </span>
  );
}

function FactsBar({ facts }: { facts: Company["fact_counts"] }) {
  if (!facts) return <span className={s.muted}>No crawl yet</span>;
  const total = facts.high + facts.medium + facts.low;
  return (
    <span className={s.setup}>
      <span className={s.factBar} aria-hidden="true">
        <span style={{ flex: facts.high, background: "var(--green)" }} />
        <span style={{ flex: facts.medium, background: "#8a8a85" }} />
        <span style={{ flex: facts.low, background: "#d6d6d1" }} />
      </span>
      <span className={s.sub}>{total ? `${facts.high} high · ${facts.medium} med · ${facts.low} low` : "None found"}</span>
    </span>
  );
}
