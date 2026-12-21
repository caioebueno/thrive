"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { dateTime, shortDate } from "@/lib/format";
import { duration, sampleLabel, snippet, source, type DataStore, type SiteVisit } from "@/lib/dataStores";
import { useTeam } from "@/lib/useTeam";
import { StatusPill } from "./DataStoresScreen";
import { AlertCircle, ChevronLeft, Spinner } from "./icons";
import { TopBar } from "./TopBar";
import d from "./dataStores.module.css";
import s from "./team.module.css";

interface Detail {
  data_store: DataStore;
  page: number;
  has_more: boolean;
  sessions: SiteVisit[];
}

const DEVICE: Record<SiteVisit["device"], string> = { desktop: "Computer", tablet: "Tablet", mobile: "Phone" };

/** One data store: its key and install code, pause/resume, and its latest visits. */
export function DataStoreScreen({ id }: { id: string }) {
  const router = useRouter();
  const fresh = useSearchParams().get("new") === "1";
  const me = useTeam();
  const email = me?.email ?? null;
  const [data, setData] = useState<Detail | null>(null);
  const [visits, setVisits] = useState<SiteVisit[]>([]);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (p: number) => {
      const res = await api<Detail>(`/v1/team/data-stores/${encodeURIComponent(id)}?page=${p}`);
      if (res.ok) {
        setData(res.data);
        setVisits((prev) => (p === 1 ? res.data.sessions : [...prev, ...res.data.sessions]));
        setError(null);
      } else if (res.error.code === "not_signed_in") router.replace("/login?error=not_signed_in");
      else setError(res.error.message);
    },
    [id, router],
  );

  useEffect(() => {
    if (email) void load(page);
  }, [email, load, page]);

  if (!email) return null;
  const store = data?.data_store;
  const admin = me?.role === "admin";

  const toggle = async () => {
    if (!store || busy) return;
    setBusy(true);
    const res = await api<{ data_store: DataStore }>(`/v1/team/data-stores/${encodeURIComponent(store.id)}`, {
      method: "PATCH",
      body: { status: store.status === "active" ? "paused" : "active" },
    });
    setBusy(false);
    if (res.ok) setData((x) => (x ? { ...x, data_store: res.data.data_store } : x));
    else setError(res.error.message);
  };

  return (
    <div className={s.page}>
      <TopBar email={email} environment={me?.environment} />
      <main className={s.main}>
        <Link href="/data-stores" className={s.back}>
          <ChevronLeft />
          Data stores
        </Link>
        {error && (
          <p className={s.error} role="alert">
            <AlertCircle /> {error}
          </p>
        )}
        {store && (
          <>
            <div className={`${s.companyHead} ${s.pageHeadRow}`}>
              <div>
                <h1 className={`serif ${s.pageTitle}`}>{store.name}</h1>
                <p className={s.metaLine}>
                  <StatusPill status={store.status} />
                  <span aria-hidden="true"> · </span>
                  {store.business ? (
                    <span>{store.business.name}</span>
                  ) : (
                    <span>Not a customer</span>
                  )}
                  <span aria-hidden="true"> · </span>
                  <span>{store.allowed_domains.length ? store.allowed_domains.join(", ") : "Any site"}</span>
                  <span aria-hidden="true"> · </span>
                  <span>Screen recordings: {sampleLabel(store.sample_rate).toLowerCase()}</span>
                  <span aria-hidden="true"> · </span>
                  <span>Made {shortDate(store.created_at)} by {store.created_by}</span>
                </p>
              </div>
              {admin && (
                <button type="button" className={store.status === "active" ? s.secondary : s.primary} onClick={toggle} disabled={busy} aria-busy={busy}>
                  {busy && <Spinner />}
                  {store.status === "active" ? "Pause recording" : "Resume recording"}
                </button>
              )}
            </div>

            <section className={s.section} aria-labelledby="install">
              <div className={s.sectionHead}>
                <h2 id="install" className={`serif ${s.sectionTitle}`}>
                  {fresh ? "Data store ready. Add it to the site" : "Add it to the site"}
                </h2>
                <p className={s.sectionLead}>
                  The key isn’t a secret: only the domains above can send with it. Inputs are always masked; wrap anything else private in
                  data-thrive-mask, or data-thrive-block to leave it out of recordings.
                </p>
              </div>
              <div className={d.keyRow}>
                <span className={s.label}>Data store key</span>
                <code className={d.key}>{store.key}</code>
                <CopyButton text={store.key} label="Copy key" />
              </div>
              <div className={d.codeBox}>
                <pre>{snippet(store.key)}</pre>
                <CopyButton text={snippet(store.key)} label="Copy code" />
              </div>
            </section>

            <section className={s.section} aria-labelledby="visits">
              <div className={s.sectionHead}>
                <h2 id="visits" className={`serif ${s.sectionTitle}`}>
                  Visits
                </h2>
                <p className={s.sectionLead}>Newest first. Click a visit to see what happened and watch the recording.</p>
              </div>
              <div className={s.scroll}>
                <table className={`${s.table} ${d.visits}`}>
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: "14%" }}>Started</th>
                      <th scope="col" style={{ width: "18%" }}>Came from</th>
                      <th scope="col" style={{ width: "16%" }}>Device</th>
                      <th scope="col" style={{ width: "9%" }} className={s.num}>Time</th>
                      <th scope="col" style={{ width: "7%" }} className={s.num}>Pages</th>
                      <th scope="col" style={{ width: "7%" }} className={s.num}>Clicks</th>
                      <th scope="col" style={{ width: "8%" }} className={s.num}>Scroll</th>
                      <th scope="col" style={{ width: "10%" }} className={s.num}>Conversions</th>
                      <th scope="col" style={{ width: "11%" }}>Recording</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visits.map((v) => {
                      const href = `/data-stores/${encodeURIComponent(store.id)}/visits/${encodeURIComponent(v.id)}`;
                      return (
                        <tr key={v.id} className={s.rowLink} onClick={() => router.push(href)}>
                          <td>
                            <Link href={href} className={s.rowName}>
                              {dateTime(v.started_at)}
                            </Link>
                          </td>
                          <td>{source(v)}</td>
                          <td className={s.muted}>{[DEVICE[v.device], v.browser, v.country].filter(Boolean).join(" · ")}</td>
                          <td className={s.num}>{duration(v.duration_s)}</td>
                          <td className={s.num}>{v.page_views}</td>
                          <td className={s.num}>
                            {v.clicks}
                            {v.rage_clicks > 0 && <span className={s.bad} title="Rage clicks"> ({v.rage_clicks}!)</span>}
                          </td>
                          <td className={s.num}>{v.max_scroll_pct}%</td>
                          <td className={s.num}>{v.conversions || "—"}</td>
                          <td className={v.recorded ? undefined : s.muted}>{v.recorded ? "Watch" : "Not recorded"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {visits.length === 0 && (
                  <p className={s.empty}>No visits yet. Once the code is on the site, visits show up here within a few seconds.</p>
                )}
              </div>
              {data?.has_more && (
                <div className={s.listFoot}>
                  <span />
                  <button type="button" className={s.secondary} onClick={() => setPage((p) => p + 1)}>
                    Show more
                  </button>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={s.secondary}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        } catch {
          // Clipboard blocked: the text is on screen to copy by hand.
        }
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}
