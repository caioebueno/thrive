"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { dateTime, money, plural, STEP, usd } from "@/lib/format";
import type { CompanyDetail, Place, Run } from "@/lib/types";
import { useTeam } from "@/lib/useTeam";
import { AlertCircle, ChevronLeft, ExternalLink, Inbox } from "./icons";
import { TopBar } from "./TopBar";
import s from "./team.module.css";

const SECTIONS = [
  { id: "profile", label: "Profile" },
  { id: "facts", label: "Facts" },
  { id: "assets", label: "Assets" },
  { id: "past-ads", label: "Past ads" },
  { id: "runs", label: "Runs" },
] as const;

/** One company: what we have stored about it. Read-only. */
export function CompanyScreen({ id }: { id: string }) {
  const router = useRouter();
  const me = useTeam();
  const email = me?.email ?? null;
  const [c, setC] = useState<CompanyDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!email) return;
    api<CompanyDetail>(`/v1/team/companies/${encodeURIComponent(id)}`).then((res) => {
      if (res.ok) setC(res.data);
      else if (res.error.code === "not_signed_in") router.replace("/login?error=not_signed_in");
      else setError(res.error.message);
    });
  }, [email, id, router]);

  if (!email) return null;

  return (
    <div className={s.page}>
      <TopBar email={email} environment={me?.environment} />
      <main className={s.main}>
        <Link href="/companies" className={s.back}>
          <ChevronLeft />
          Companies
        </Link>
        {error && (
          <p className={s.error} role="alert">
            <AlertCircle /> {error}
          </p>
        )}
        {c && <Company c={c} />}
      </main>
    </div>
  );
}

function Company({ c }: { c: CompanyDetail }) {
  const meta = [
    c.owner_email,
    `Joined ${dateTime(c.signed_up_at).split(",")[0]}`,
    c.step === "ready" ? "Setup done" : `In setup: ${STEP[c.step] ?? c.step}`,
    c.facebook?.ad_account ? `Ad account: ${c.facebook.ad_account}` : null,
    c.budget ? `${money(c.budget.weekly_amount_cents, c.budget.currency)} a week` : null,
  ].filter((x): x is string => Boolean(x));

  return (
    <>
      <div className={s.companyHead}>
        <h1 className={`serif ${s.pageTitle}`}>{c.name ?? "No business yet"}</h1>
        <p className={s.metaLine}>
          {meta.map((m, i) => (
            <span key={m}>
              {i > 0 && <span aria-hidden="true"> · </span>}
              {m}
            </span>
          ))}
        </p>
      </div>

      <nav className={s.tabs} aria-label="Sections">
        {SECTIONS.map((x) => (
          <a key={x.id} href={`#${x.id}`}>
            {x.label}
          </a>
        ))}
      </nav>

      <Profile c={c} />
      <Facts places={c.places} />
      <Section id="assets" title="Assets" lead="Photos, videos and logos, stored as links to where they live online.">
        <Empty>Nothing stored yet. The crawler doesn’t keep photos, videos or logos yet.</Empty>
      </Section>
      <Section id="past-ads" title="Past ads" lead="Every ad that ran as this business, from any ad account. Results go back about 37 months.">
        <Empty>Nothing stored yet. Past ads show here once we read them from Meta.</Empty>
      </Section>
      <Runs runs={c.runs} />
    </>
  );
}

function Section({ id, title, lead, children }: { id: string; title: string; lead: string; children: ReactNode }) {
  return (
    <section id={id} className={s.section} aria-labelledby={`${id}-title`}>
      <div className={s.sectionHead}>
        <h2 id={`${id}-title`} className={`serif ${s.sectionTitle}`}>
          {title}
        </h2>
        <p className={s.sectionLead}>{lead}</p>
      </div>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className={s.emptyBlock}>
      <Inbox />
      <span>{children}</span>
    </div>
  );
}

function Sure({ level }: { level: string }) {
  return (
    <span className={s.sure}>
      <span className={s.sureDot} data-level={level} aria-hidden="true" />
      {level}
    </span>
  );
}

const SOURCE: Record<string, string> = { lookup: "crawl", user: "owner" };

/** What we know today, one card per value: the owner's answers and what Meta told us. */
function Profile({ c }: { c: CompanyDetail }) {
  const items: { key: string; value: string; source: string }[] = [];
  if (c.name) items.push({ key: "business.name", value: c.name, source: "owner" });
  if (c.presence) items.push({ key: "business.found_online", value: c.presence, source: "owner" });
  if (c.phone) items.push({ key: "business.phone", value: c.phone, source: "owner" });
  if (c.facebook?.page) items.push({ key: "meta.page", value: c.facebook.page, source: "meta" });
  if (c.facebook?.ad_account) items.push({ key: "meta.ad_account", value: c.facebook.ad_account, source: "meta" });
  if (c.budget) items.push({ key: "budget.weekly", value: money(c.budget.weekly_amount_cents, c.budget.currency), source: "owner" });
  if (c.owner_notes) items.push({ key: "owner.notes", value: c.owner_notes, source: "owner" });

  return (
    <Section id="profile" title="Profile" lead="The best current value for each fact. For now that’s the owner’s answers and what Meta told us.">
      {items.length ? (
        <div className={s.profile}>
          {items.map((it) => (
            <div key={it.key} className={s.profileItem}>
              <code className={s.key}>{it.key}</code>
              <span className={s.profileValue}>{it.value}</span>
              <span className={s.profileMeta}>
                <Sure level="high" />
                <span className={s.source}>{it.source}</span>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <Empty>Nothing stored yet. This owner hasn’t told us about their business.</Empty>
      )}
    </Section>
  );
}

type FactFilter = "all" | "kept" | "low" | "owner";

/** Places are the facts stored today: each with how sure we are and where it came from. */
function Facts({ places }: { places: Place[] }) {
  const [filter, setFilter] = useState<FactFilter>("all");
  const shown = useMemo(
    () =>
      places.filter((p) =>
        filter === "kept" ? p.confirmed : filter === "low" ? p.confidence === "low" : filter === "owner" ? p.source === "user" : true,
      ),
    [places, filter],
  );
  const chips: { key: FactFilter; label: string; n?: number }[] = [
    { key: "all", label: "All", n: places.length },
    { key: "kept", label: "Kept only" },
    { key: "low", label: "Low confidence", n: places.filter((p) => p.confidence === "low").length },
    { key: "owner", label: "From owner", n: places.filter((p) => p.source === "user").length },
  ];

  return (
    <Section id="facts" title="Facts" lead="Every place we stored, with where it came from. Faded rows weren’t kept by the owner.">
      {places.length === 0 ? (
        <Empty>Nothing stored yet. Places show here after the first crawl.</Empty>
      ) : (
        <>
          <div className={s.chips} role="group" aria-label="Show">
            {chips.map((x) => (
              <button key={x.key} type="button" className={s.chip} aria-pressed={filter === x.key} onClick={() => setFilter(x.key)}>
                {x.label}
                {x.n !== undefined && ` ${x.n}`}
              </button>
            ))}
          </div>
          <div className={s.scroll}>
            <table className={`${s.table} ${s.facts}`}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "20%" }}>Key</th>
                  <th scope="col" style={{ width: "28%" }}>Value</th>
                  <th scope="col" style={{ width: "11%" }}>Sure</th>
                  <th scope="col" style={{ width: "10%" }}>Source</th>
                  <th scope="col" style={{ width: "22%" }}>Page</th>
                  <th scope="col" style={{ width: "9%" }}>Kept</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => (
                  <tr key={p.id} className={p.confirmed ? undefined : s.faded}>
                    <td>
                      <code className={s.key}>place.{p.kind}</code>
                    </td>
                    <td>
                      {p.name}
                      {p.label && <span className={s.muted}> · {p.label}</span>}
                    </td>
                    <td>
                      <Sure level={p.confidence} />
                    </td>
                    <td>
                      <span className={s.source}>{SOURCE[p.source] ?? p.source}</span>
                    </td>
                    <td>
                      {p.url ? (
                        <a className={s.pageLink} href={p.url} target="_blank" rel="noopener noreferrer nofollow">
                          {p.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                          <ExternalLink />
                        </a>
                      ) : (
                        <span className={s.muted}>{p.phone ?? "—"}</span>
                      )}
                    </td>
                    <td className={s.muted}>{p.confirmed ? "Yes" : "No"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shown.length === 0 && <p className={s.empty}>None here.</p>}
          </div>
        </>
      )}
    </Section>
  );
}

const RUN_STATUS: Record<string, string> = { queued: "Queued", running: "Running…", done: "Done", empty: "Nothing found", failed: "Failed" };

function Runs({ runs }: { runs: Run[] }) {
  return (
    <Section id="runs" title="Runs" lead="Each crawl, with what it cost. No page content is kept.">
      {runs.length === 0 ? (
        <Empty>No runs yet. The first crawl starts when the owner tells us where they sell.</Empty>
      ) : (
        <div className={s.scroll}>
          <table className={`${s.table} ${s.runs}`}>
            <thead>
              <tr>
                <th scope="col" style={{ width: "14%" }}>Type</th>
                <th scope="col" style={{ width: "20%" }}>Started</th>
                <th scope="col" style={{ width: "26%" }}>Read</th>
                <th scope="col" style={{ width: "10%" }} className={s.num}>Cost</th>
                <th scope="col" style={{ width: "30%" }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => {
                const read = [
                  r.pages_read != null ? plural(r.pages_read, "page") : null,
                  r.searches != null ? plural(r.searches, "search", "searches") : null,
                ].filter(Boolean);
                return (
                  <tr key={r.id}>
                    <td>
                      Crawl
                      {r.attempt > 1 && <span className={s.muted}> · try {r.attempt}</span>}
                    </td>
                    <td>{dateTime(r.started_at ?? r.created_at)}</td>
                    <td>{read.length ? read.join(" · ") : "—"}</td>
                    <td className={s.num}>{r.cost_usd != null ? usd(r.cost_usd) : "—"}</td>
                    <td>
                      {r.status === "failed" ? (
                        <span className={s.bad}>Failed{r.error ? `: ${r.error}` : ""}</span>
                      ) : (
                        <>
                          {RUN_STATUS[r.status] ?? r.status}
                          {r.stopped_by && <span className={s.muted}> · stopped by {r.stopped_by.replace(/_/g, " ")}</span>}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
