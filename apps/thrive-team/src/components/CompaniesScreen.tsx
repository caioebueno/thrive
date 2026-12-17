"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { money, plural, shortDate, STEP } from "@/lib/format";
import type { Company, CompanyList } from "@/lib/types";
import { useTeam } from "@/lib/useTeam";
import { AlertCircle, Spinner } from "./icons";
import { ResetData } from "./ResetData";
import { TopBar } from "./TopBar";
import s from "./team.module.css";

type Filter = "all" | "done" | "setup";
type Sort = "newest" | "name" | "active";

const LOOKUP: Record<string, string> = { queued: "Queued", running: "Running…", done: "Done", empty: "Nothing found", failed: "Failed" };

/** Every owner account, for Thrive staff. Read-only; a row opens the company. */
export function CompaniesScreen() {
  const router = useRouter();
  const me = useTeam();
  const email = me?.email ?? null;
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("newest");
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

  const chips: { key: Filter; label: string; n?: number }[] = [
    { key: "all", label: "All", n: counts?.all },
    { key: "done", label: "Setup done", n: counts?.done },
    { key: "setup", label: "Still in setup", n: counts?.setup },
  ];

  return (
    <div className={s.page}>
      <TopBar email={email} environment={me?.environment} />
      <main className={`${s.main} ${s.listPage}`}>
        <div className={`${s.pageHead} ${s.pageHeadRow}`}>
          <div>
            <h1 className={`serif ${s.pageTitle}`}>Companies</h1>
            <p className={s.pageLead}>Every business on Thrive and what we know about it.</p>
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
              <option value="newest">Newest first</option>
              <option value="name">Name</option>
              <option value="active">Last active</option>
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
                  <th scope="col" style={{ width: "19%" }}>Business</th>
                  <th scope="col" style={{ width: "20%" }}>Owner</th>
                  <th scope="col" style={{ width: "12%" }}>Setup</th>
                  <th scope="col" style={{ width: "7%" }} className={s.num}>Places</th>
                  <th scope="col" style={{ width: "11%" }}>Last crawl</th>
                  <th scope="col" style={{ width: "14%" }}>Facebook</th>
                  <th scope="col" style={{ width: "9%" }} className={s.num}>Budget</th>
                  <th scope="col" style={{ width: "8%" }}>Joined</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const href = `/companies/${encodeURIComponent(c.user_id)}`;
                  return (
                    <tr key={c.user_id} className={s.rowLink} onClick={() => router.push(href)}>
                      <td>
                        <Link href={href} className={c.name ? s.rowName : `${s.rowName} ${s.muted}`}>
                          {c.name ?? "No business yet"}
                        </Link>
                      </td>
                      <td className={s.muted}>{c.owner_email}</td>
                      <td className={c.step === "ready" ? undefined : s.muted}>{STEP[c.step] ?? c.step}</td>
                      <td className={s.num}>{c.business_id ? c.places_kept : "—"}</td>
                      <td>
                        {c.last_lookup ? (
                          c.last_lookup.status === "running" || c.last_lookup.status === "queued" ? (
                            LOOKUP[c.last_lookup.status]
                          ) : c.last_lookup.status === "failed" ? (
                            <span className={s.bad}>Failed {shortDate(c.last_lookup.at)}</span>
                          ) : (
                            shortDate(c.last_lookup.at)
                          )
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className={s.muted}>{c.facebook?.ad_account ?? c.facebook?.page ?? "—"}</td>
                      <td className={s.num}>{c.budget ? money(c.budget.weekly_amount_cents, c.budget.currency) : "—"}</td>
                      <td>{shortDate(c.signed_up_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!loading && rows.length === 0 && (
              <p className={s.empty}>
                {filter === "done" ? "No company has finished setup yet." : filter === "setup" ? "No company is in setup right now." : "No companies yet."}
              </p>
            )}
          </div>
        )}

        {/* Phone: stacked rows instead of a table. */}
        {!error && (
          <ul className={s.cards} aria-busy={loading}>
            {rows.map((c) => (
              <li key={c.user_id}>
                <Link href={`/companies/${encodeURIComponent(c.user_id)}`} className={s.card}>
                  <span className={s.cardTop}>
                    <span className={c.name ? s.rowName : `${s.rowName} ${s.muted}`}>{c.name ?? "No business yet"}</span>
                    <span className={s.cardStep}>{STEP[c.step] ?? c.step}</span>
                  </span>
                  <span className={s.muted}>{c.owner_email}</span>
                  <span className={s.cardMeta}>
                    {[
                      c.business_id ? plural(c.places_kept, "place") : null,
                      c.budget ? `${money(c.budget.weekly_amount_cents, c.budget.currency)} a week` : null,
                      c.last_lookup ? `Crawl ${shortDate(c.last_lookup.at)}` : null,
                      `Joined ${shortDate(c.signed_up_at)}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </Link>
              </li>
            ))}
            {!loading && rows.length === 0 && <li className={s.empty}>No companies here yet.</li>}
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
