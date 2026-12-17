"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { formatMoney, moneyFormat } from "@/lib/money";
import { AlertCircle } from "../icons";
import { Logo } from "../Logo";
import s from "./team.module.css";

interface Company {
  user_id: string;
  business_id: string | null;
  name: string | null;
  owner_email: string;
  step: string;
  signed_up_at: string;
  last_login_at: string | null;
  facebook: { page: string | null; ad_account: string | null } | null;
  budget: { weekly_amount_cents: number; currency: string } | null;
  places_kept: number;
  last_lookup: { at: string; status: string | null } | null;
}

type Sort = "newest" | "name" | "active";

const STEP: Record<string, string> = {
  connect_facebook: "Connect Facebook",
  pick_assets: "Pick page and account",
  business: "Your business",
  budget: "Budget",
  setting_up: "Setting up",
  ready: "Ready",
};

const LOOKUP: Record<string, string> = { queued: "Queued", running: "Running", done: "Done", failed: "Failed" };

const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const date = (iso: string | null) => (iso ? day.format(new Date(iso)) : "—");

/** Every owner account, for Thrive staff. Read-only. */
export function TeamCompanies() {
  const router = useRouter();
  const [me, setMe] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("newest");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ companies: Company[]; has_more: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<{ email: string }>("/v1/team/me").then((res) => {
      if (res.ok) setMe(res.data.email);
      else router.replace("/team/login?error=not_signed_in");
    });
  }, [router]);

  // Search as they type, a moment after they stop.
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (!me) return;
    let live = true;
    setLoading(true);
    const params = new URLSearchParams({ sort, page: String(page) });
    if (query) params.set("q", query);
    api<{ companies: Company[]; has_more: boolean }>(`/v1/team/companies?${params}`).then((res) => {
      if (!live) return;
      setLoading(false);
      if (res.ok) {
        setData(res.data);
        setError(null);
      } else if (res.error.code === "not_signed_in") {
        router.replace("/team/login?error=not_signed_in");
      } else {
        setError(res.error.message);
      }
    });
    return () => {
      live = false;
    };
  }, [me, query, sort, page, router]);

  const logOut = async () => {
    await api("/v1/team/auth/logout", { method: "POST" });
    router.replace("/team/login");
  };

  if (!me) return null;
  const rows = data?.companies ?? [];

  return (
    <div className={s.page}>
      <header className={s.top}>
        <div className={s.brand}>
          <Logo height={24} />
          <span className={s.badge}>Team</span>
        </div>
        <div className={s.who}>
          <span className={s.email}>{me}</span>
          <button type="button" className={s.quiet} onClick={logOut}>
            Log out
          </button>
        </div>
      </header>

      <main className={s.main}>
        <div className={s.head}>
          <h1 className={`serif ${s.title}`}>Companies</h1>
          <p className={s.lead}>Every owner account on Thrive. Nothing here changes their data.</p>
        </div>

        <div className={s.tools}>
          <label className={s.search}>
            <span className={s.visuallyHidden}>Search companies</span>
            <input
              type="search"
              className={s.input}
              placeholder="Search by business name or owner email"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              maxLength={120}
            />
          </label>
          <label className={s.sortLabel}>
            Sort
            <select
              className={s.select}
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as Sort);
                setPage(1);
              }}
            >
              <option value="newest">Newest</option>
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
          <div className={s.tableWrap} aria-busy={loading}>
            <table className={s.table}>
              <thead>
                <tr>
                  <th scope="col">Company</th>
                  <th scope="col">Step</th>
                  <th scope="col">Facebook</th>
                  <th scope="col" className={s.num}>
                    Places
                  </th>
                  <th scope="col" className={s.num}>
                    Weekly budget
                  </th>
                  <th scope="col">Last lookup</th>
                  <th scope="col">Signed up</th>
                  <th scope="col">Last active</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.user_id}>
                    <td>
                      <div className={c.name ? s.name : `${s.name} ${s.muted}`}>{c.name ?? "No business yet"}</div>
                      <div className={s.sub}>{c.owner_email}</div>
                    </td>
                    <td>
                      <span className={c.step === "ready" ? `${s.step} ${s.ready}` : s.step}>{STEP[c.step] ?? c.step}</span>
                    </td>
                    <td>
                      {c.facebook ? (
                        <>
                          <div>{c.facebook.page ?? "—"}</div>
                          <div className={s.sub}>{c.facebook.ad_account ?? "No ad account"}</div>
                        </>
                      ) : (
                        <span className={s.muted}>Not connected</span>
                      )}
                    </td>
                    <td className={s.num}>{c.business_id ? c.places_kept : <span className={s.muted}>—</span>}</td>
                    <td className={s.num}>
                      {c.budget ? formatMoney(c.budget.weekly_amount_cents, moneyFormat(c.budget.currency)) : <span className={s.muted}>—</span>}
                    </td>
                    <td>
                      {c.last_lookup ? (
                        <>
                          <div>{date(c.last_lookup.at)}</div>
                          <div className={c.last_lookup.status === "failed" ? `${s.sub} ${s.bad}` : s.sub}>
                            {LOOKUP[c.last_lookup.status ?? ""] ?? c.last_lookup.status}
                          </div>
                        </>
                      ) : (
                        <span className={s.muted}>—</span>
                      )}
                    </td>
                    <td>{date(c.signed_up_at)}</td>
                    <td>{date(c.last_login_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!loading && rows.length === 0 && (
              <p className={s.empty}>{query ? `No company matches “${query}”.` : "No companies yet."}</p>
            )}
          </div>
        )}

        {(page > 1 || data?.has_more) && (
          <nav className={s.pager} aria-label="Pages">
            <button type="button" className={s.pageBtn} disabled={page === 1 || loading} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            <span className={s.sub}>Page {page}</span>
            <button type="button" className={s.pageBtn} disabled={!data?.has_more || loading} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </nav>
        )}
      </main>
    </div>
  );
}
