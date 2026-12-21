"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { ago, dateTime, HELP_REASON, money, plural, reachBy, shortDate, STEP, usd } from "@/lib/format";
import { STEPS } from "@/lib/planRun";
import type { PlanRun } from "@/lib/types";
import type { Asset, CompanyDetail, Fact, FactValue, HelpRequest, PastAd, Place, ProfileEntry, Run, SocialAccount } from "@/lib/types";
import { useTeam } from "@/lib/useTeam";
import { AlertCircle, ChevronLeft, ExternalLink, Inbox, Spinner } from "./icons";
import { TopBar } from "./TopBar";
import s from "./team.module.css";

const SECTIONS = [
  { id: "help", label: "Help" },
  { id: "profile", label: "Profile" },
  { id: "facts", label: "Facts" },
  { id: "places", label: "Places" },
  { id: "social", label: "Social" },
  { id: "assets", label: "Assets" },
  { id: "past-ads", label: "Past ads" },
  { id: "runs", label: "Runs" },
  { id: "agent-runs", label: "Agent runs" },
] as const;

/** One company: everything we gathered about it. Admins can crawl again or read Meta again. */
export function CompanyScreen({ id }: { id: string }) {
  const router = useRouter();
  const me = useTeam();
  const email = me?.email ?? null;
  const [c, setC] = useState<CompanyDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await api<CompanyDetail>(`/v1/team/companies/${encodeURIComponent(id)}`);
    if (res.ok) {
      setC(res.data);
      setError(null);
    } else if (res.error.code === "not_signed_in") router.replace("/login?error=not_signed_in");
    else setError(res.error.message);
  }, [id, router]);

  useEffect(() => {
    if (email) void load();
  }, [email, load]);

  // While a run is going, check again every few seconds.
  const busy = c?.runs.some((r) => r.status === "queued" || r.status === "running") ?? false;
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [busy, load]);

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
        {c && <Company c={c} admin={me?.role === "admin"} busy={busy} onStarted={load} />}
      </main>
    </div>
  );
}

function Company({ c, admin, busy, onStarted }: { c: CompanyDetail; admin: boolean; busy: boolean; onStarted: () => Promise<void> }) {
  const meta = [
    c.owner_email,
    `Joined ${dateTime(c.signed_up_at).split(",")[0]}`,
    c.step === "ready" ? "Setup done" : `In setup: ${STEP[c.step] ?? c.step}`,
    c.facebook?.ad_account ? `Ad account: ${c.facebook.ad_account}` : null,
    c.facebook?.page ? `Page: ${c.facebook.page}` : null,
    c.budget ? `${money(c.budget.weekly_amount_cents, c.budget.currency)} a week` : null,
  ].filter((x): x is string => Boolean(x));

  return (
    <>
      <div className={`${s.companyHead} ${s.pageHeadRow}`}>
        <div>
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
        {admin && c.business_id && <RunButtons c={c} busy={busy} onStarted={onStarted} />}
      </div>

      <nav className={s.tabs} aria-label="Sections">
        {SECTIONS.map((x) => (
          <a key={x.id} href={`#${x.id}`}>
            {x.label}
          </a>
        ))}
      </nav>

      <HelpRequests c={c} admin={admin} onChanged={onStarted} />
      <Profile profile={c.profile} />
      <Facts facts={c.facts} />
      <Places places={c.places} />
      <Social accounts={c.social_accounts ?? []} />
      <Assets assets={c.assets} />
      <PastAds c={c} />
      <Runs runs={c.runs} />
      <AgentRuns c={c} admin={admin} />
    </>
  );
}

/** Every time the owner asked us for help during setup, and who handled it. */
function HelpRequests({ c, admin, onChanged }: { c: CompanyDetail; admin: boolean; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const markHandled = async (h: HelpRequest) => {
    setBusy(h.id);
    setErr(null);
    const res = await api(`/v1/team/companies/${encodeURIComponent(c.user_id)}/help/${encodeURIComponent(h.id)}/handled`, { method: "POST" });
    if (res.ok) await onChanged();
    else setErr(res.error.message);
    setBusy(null);
  };
  const list = c.help_requests ?? [];
  return (
    <Section id="help" title="Help" lead="Every time they asked us to set something up with them, newest first.">
      {list.length === 0 ? (
        <Empty>They haven’t asked for help.</Empty>
      ) : (
        <div className={s.scroll}>
          <table className={`${s.table} ${s.runs}`}>
            <thead>
              <tr>
                <th scope="col">Asked</th>
                <th scope="col">Why</th>
                <th scope="col">Reach them</th>
                <th scope="col">Stuck on</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {list.map((h) => (
                <tr key={h.id} className={s.alignTop}>
                  <td>
                    {dateTime(h.created_at)}
                    <span className={s.sub}>{ago(h.created_at)}</span>
                  </td>
                  <td>
                    {HELP_REASON[h.reason ?? ""] ?? h.reason ?? "—"}
                    {h.note && <span className={s.sub}>“{h.note}”</span>}
                  </td>
                  <td>
                    {h.name ?? "—"}
                    <span className={s.sub}>{reachBy(h.channel, h.contact)}</span>
                  </td>
                  <td>{STEP[h.step] ?? h.step}</td>
                  <td>
                    {h.handled_at ? (
                      <span className={s.muted}>
                        Handled {shortDate(h.handled_at)}
                        {h.handled_by && <span className={s.sub}>by {h.handled_by}</span>}
                      </span>
                    ) : (
                      <span className={s.help}>
                        <span className={s.helpOpen}>Waiting on us</span>
                        {admin && (
                          <button type="button" className={s.textBtn} disabled={busy !== null} onClick={() => void markHandled(h)}>
                            {busy === h.id && <Spinner />}
                            Mark handled
                          </button>
                        )}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {err && (
        <p className={s.error} role="alert">
          <AlertCircle /> {err}
        </p>
      )}
    </Section>
  );
}

type RunKind = "crawl" | "read-meta" | "read-social";
const STARTED: Record<RunKind, string> = {
  crawl: "Crawl started. Runs updates as it goes.",
  "read-meta": "Meta read started. Runs updates as it goes.",
  "read-social": "Social read started. Runs updates as it goes.",
};

/** Admin only: start a crawl, a Meta read or a social read. All are logged by the API. */
function RunButtons({ c, busy, onStarted }: { c: CompanyDetail; busy: boolean; onStarted: () => Promise<void> }) {
  const [starting, setStarting] = useState<RunKind | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const start = async (what: RunKind) => {
    setStarting(what);
    setNote(null);
    const res = await api(`/v1/team/companies/${encodeURIComponent(c.user_id)}/${what}`, { method: "POST" });
    setStarting(null);
    if (res.ok) {
      setNote({ ok: true, text: STARTED[what] });
      await onStarted();
    } else setNote({ ok: false, text: res.error.message });
  };
  return (
    <div className={s.runButtons}>
      <div className={s.runButtonRow}>
        <button type="button" className={s.secondary} disabled={starting !== null || busy} onClick={() => start("crawl")}>
          {starting === "crawl" && <Spinner />}
          Crawl again
        </button>
        <button type="button" className={s.secondary} disabled={starting !== null || busy || !c.facebook} onClick={() => start("read-meta")}>
          {starting === "read-meta" && <Spinner />}
          Read Meta again
        </button>
        <button type="button" className={s.secondary} disabled={starting !== null || busy} onClick={() => start("read-social")}>
          {starting === "read-social" && <Spinner />}
          Read social again
        </button>
      </div>
      {note ? (
        <p className={note.ok ? s.runNote : s.bad} role="status">
          {note.text}
        </p>
      ) : busy ? (
        <p className={s.runNote} role="status">
          A run is going. This page updates by itself.
        </p>
      ) : !c.facebook ? (
        <p className={s.runNote}>Read Meta needs the owner to connect Facebook.</p>
      ) : null}
    </div>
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

const PLACE_SOURCE: Record<string, string> = { lookup: "crawl", user: "owner" };

function show(v: FactValue): string {
  return Array.isArray(v) ? v.join(" · ") : v;
}

function host(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
}

function PageLink({ url }: { url: string | null }) {
  if (!url) return <span className={s.muted}>—</span>;
  return (
    <a className={s.pageLink} href={url} target="_blank" rel="noopener noreferrer nofollow">
      {host(url)}
      <ExternalLink />
    </a>
  );
}

/** The best current value for each fact: the owner's answer first, then the surest, then the newest. */
function Profile({ profile }: { profile: ProfileEntry[] }) {
  return (
    <Section id="profile" title="Profile" lead="The best current value for each fact. The owner’s answers win, then what we’re surest of.">
      {profile.length ? (
        <div className={s.profile}>
          {profile.map((it) => (
            <div key={it.key} className={s.profileItem}>
              <code className={s.key}>{it.key}</code>
              <span className={s.profileValue}>{show(it.value)}</span>
              <span className={s.profileMeta}>
                <Sure level={it.confidence} />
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

type FactFilter = "current" | "all" | "low" | "owner" | "crawl" | "meta" | "social" | "web";

/** Every fact we stored, with how sure we are, where it came from and the words that show it. */
function Facts({ facts }: { facts: Fact[] }) {
  const [filter, setFilter] = useState<FactFilter>("current");
  const current = facts.filter((f) => !f.replaced);
  const shown = useMemo(
    () =>
      facts.filter((f) =>
        filter === "all"
          ? true
          : filter === "current"
            ? !f.replaced
            : filter === "low"
              ? !f.replaced && f.confidence === "low"
              : !f.replaced && f.source === filter,
      ),
    [facts, filter],
  );
  const chips: { key: FactFilter; label: string; n: number }[] = [
    { key: "current", label: "Current", n: current.length },
    { key: "all", label: "With older", n: facts.length },
    { key: "low", label: "Low confidence", n: current.filter((f) => f.confidence === "low").length },
    { key: "owner", label: "Owner", n: current.filter((f) => f.source === "owner").length },
    { key: "crawl", label: "Crawl", n: current.filter((f) => f.source === "crawl").length },
    { key: "meta", label: "Meta", n: current.filter((f) => f.source === "meta").length },
    { key: "social", label: "Social", n: current.filter((f) => f.source === "social").length },
    { key: "web", label: "Web (agents)", n: current.filter((f) => f.source === "web").length },
  ];

  return (
    <Section id="facts" title="Facts" lead="Everything we stored, with where it came from. Faded rows were replaced by a newer run.">
      {facts.length === 0 ? (
        <Empty>Nothing stored yet. Facts show here after the first crawl or Meta read.</Empty>
      ) : (
        <>
          <div className={s.chips} role="group" aria-label="Show">
            {chips.map((x) => (
              <button key={x.key} type="button" className={s.chip} aria-pressed={filter === x.key} onClick={() => setFilter(x.key)}>
                {x.label} {x.n}
              </button>
            ))}
          </div>
          <div className={s.scroll}>
            <table className={`${s.table} ${s.facts}`}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "16%" }}>Key</th>
                  <th scope="col" style={{ width: "24%" }}>Value</th>
                  <th scope="col" style={{ width: "9%" }}>Sure</th>
                  <th scope="col" style={{ width: "8%" }}>Source</th>
                  <th scope="col" style={{ width: "15%" }}>Page</th>
                  <th scope="col" style={{ width: "20%" }}>Quote</th>
                  <th scope="col" style={{ width: "8%" }}>When</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((f) => (
                  <tr key={f.id} className={f.replaced ? s.faded : undefined}>
                    <td>
                      <code className={s.key}>{f.key}</code>
                    </td>
                    <td>{show(f.value)}</td>
                    <td>
                      <Sure level={f.confidence} />
                    </td>
                    <td>
                      <span className={s.source}>{f.source}</span>
                    </td>
                    <td>
                      <PageLink url={f.source_url} />
                    </td>
                    <td className={s.muted}>{f.evidence ? `“${f.evidence}”` : "—"}</td>
                    <td className={s.muted}>{shortDate(f.observed_at)}</td>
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

/** Where they sell: the places the crawl found, and whether the owner kept them. */
function Places({ places }: { places: Place[] }) {
  return (
    <Section id="places" title="Places" lead="Where they sell, from the crawl and the owner. Faded rows weren’t kept by the owner.">
      {places.length === 0 ? (
        <Empty>Nothing stored yet. Places show here after the first crawl.</Empty>
      ) : (
        <div className={s.scroll}>
          <table className={`${s.table} ${s.facts}`}>
            <thead>
              <tr>
                <th scope="col" style={{ width: "18%" }}>Kind</th>
                <th scope="col" style={{ width: "30%" }}>Name</th>
                <th scope="col" style={{ width: "11%" }}>Sure</th>
                <th scope="col" style={{ width: "10%" }}>Source</th>
                <th scope="col" style={{ width: "22%" }}>Page</th>
                <th scope="col" style={{ width: "9%" }}>Kept</th>
              </tr>
            </thead>
            <tbody>
              {places.map((p) => (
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
                    <span className={s.source}>{PLACE_SOURCE[p.source] ?? p.source}</span>
                  </td>
                  <td>{p.url ? <PageLink url={p.url} /> : <span className={s.muted}>{p.phone ?? "—"}</span>}</td>
                  <td className={s.muted}>{p.confirmed ? "Yes" : "No"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

const NETWORK: Record<string, string> = {
  instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", youtube: "YouTube",
  linkedin: "LinkedIn", pinterest: "Pinterest", threads: "Threads", x: "X",
};
const ACCOUNT_STATUS: Record<string, string> = { read: "Read", not_found: "Not found", failed: "Failed", skipped: "Skipped (credit cap)" };

/** Their public social accounts, as of the last social read. Faded rows couldn't be read. */
function Social({ accounts }: { accounts: SocialAccount[] }) {
  return (
    <Section id="social" title="Social" lead="Public accounts we read, up to 24 months of posts each. Only counts, captions and links are kept.">
      {accounts.length === 0 ? (
        <Empty>No accounts read yet. A social read starts after the crawl finds their profiles.</Empty>
      ) : (
        <div className={s.scroll}>
          <table className={`${s.table} ${s.facts}`}>
            <thead>
              <tr>
                <th scope="col" style={{ width: "26%" }}>Account</th>
                <th scope="col" style={{ width: "12%" }} className={s.num}>Followers</th>
                <th scope="col" style={{ width: "14%" }} className={s.num}>Posts read</th>
                <th scope="col" style={{ width: "24%" }}>Found from</th>
                <th scope="col" style={{ width: "24%" }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={`${a.network}:${a.handle}`} className={a.status === "read" ? undefined : s.faded}>
                  <td>
                    <a className={s.pageLink} href={a.url} target="_blank" rel="noopener noreferrer nofollow">
                      {NETWORK[a.network] ?? a.network} {a.network === "facebook" || a.network === "linkedin" ? a.handle : `@${a.handle.replace(/^@/, "")}`}
                    </a>
                    {a.name && <span className={s.muted}> · {a.name}</span>}
                  </td>
                  <td className={s.num}>{a.followers != null ? a.followers.toLocaleString("en-US") : "—"}</td>
                  <td className={s.num}>
                    {a.posts_read.toLocaleString("en-US")}
                    {a.posts_count != null && <span className={s.muted}> of {a.posts_count.toLocaleString("en-US")}</span>}
                  </td>
                  <td className={s.muted}>{a.found_from === "places" ? "Crawl" : a.found_from.replace(/^linked from/, "Linked from")}</td>
                  <td>{ACCOUNT_STATUS[a.status] ?? a.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

/** Photos, videos and logos, as links to where they live. Pictures load from their own site. */
function Assets({ assets }: { assets: Asset[] }) {
  return (
    <Section id="assets" title="Assets" lead="Photos, videos and logos from their own pages and best social posts, stored as links to where they live online.">
      {assets.length === 0 ? (
        <Empty>Nothing stored yet. Photos and logos show here after a crawl reads their own site.</Empty>
      ) : (
        <ul className={s.assets}>
          {assets.map((a) => (
            <li key={a.id} className={s.asset}>
              <a href={a.url} target="_blank" rel="noopener noreferrer nofollow" className={s.assetThumb}>
                {a.kind === "video" ? (
                  <span className={s.assetVideo}>Video</span>
                ) : (
                  <img src={a.url} alt={a.description ?? ""} loading="lazy" referrerPolicy="no-referrer" />
                )}
              </a>
              <span className={s.assetMeta}>
                <span className={s.source}>{a.kind}</span>
                <span className={s.muted}>{a.page_url ? host(a.page_url) : host(a.url)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

const RESULT_LABELS: [keyof PastAd["results"], string, string][] = [
  ["sales", "sale", "sales"],
  ["sign_ups", "sign-up", "sign-ups"],
  ["calls", "call", "calls"],
  ["messages", "message", "messages"],
];

const monthFmt = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
function monthName(m: string) {
  return monthFmt.format(new Date(`${m}-01T00:00:00Z`));
}

/** Every ad that ran as this business, added up over the months it ran. */
function PastAds({ c }: { c: CompanyDetail }) {
  const sum = c.past_ads_summary;
  const ads = c.past_ads;
  return (
    <Section
      id="past-ads"
      title="Past ads"
      lead="Every ad that ran as this business, from any ad account the owner’s login reaches. About 37 months back."
    >
      {ads.length === 0 ? (
        <Empty>
          {sum.last_read_at
            ? `Meta read on ${shortDate(sum.last_read_at)}: no ads ran as this business.`
            : "Nothing stored yet. Past ads show here once we read them from Meta."}
        </Empty>
      ) : (
        <>
          <p className={s.summaryLine}>
            {plural(sum.ads, "ad")} · {plural(sum.ad_accounts, "ad account")} ·{" "}
            {sum.spend.map((x) => money(x.cents, x.currency)).join(" + ")} spent
            {sum.last_read_at && <span className={s.muted}> · read {shortDate(sum.last_read_at)}</span>}
          </p>
          <div className={s.scroll}>
            <table className={`${s.table} ${s.pastAds}`}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "26%" }}>Ad</th>
                  <th scope="col" style={{ width: "14%" }}>Account</th>
                  <th scope="col" style={{ width: "15%" }}>When</th>
                  <th scope="col" style={{ width: "11%" }}>Goal</th>
                  <th scope="col" style={{ width: "10%" }} className={s.num}>Spend</th>
                  <th scope="col" style={{ width: "14%" }}>Results</th>
                  <th scope="col" style={{ width: "10%" }} className={s.num}>Per result</th>
                </tr>
              </thead>
              <tbody>
                {ads.map((a) => {
                  const results = RESULT_LABELS.filter(([k]) => a.results[k] > 0);
                  const main = results[0];
                  const per = main ? money(Math.round(a.spend_cents / a.results[main[0]]), a.currency) : "—";
                  return (
                    <tr key={a.ad_id}>
                      <td>
                        <span className={s.adName}>{a.title ?? a.ad_name}</span>
                        <span className={s.muted}>
                          {a.campaign_name}
                          {a.status && ` · ${a.status.toLowerCase().replace(/_/g, " ")}`}
                        </span>
                      </td>
                      <td>{a.ad_account_name}</td>
                      <td>
                        {a.first_month === a.last_month ? monthName(a.first_month) : `${monthName(a.first_month)} – ${monthName(a.last_month)}`}
                      </td>
                      <td className={s.muted}>{a.objective ? a.objective.replace(/^OUTCOME_/, "").toLowerCase().replace(/_/g, " ") : "—"}</td>
                      <td className={s.num}>{money(a.spend_cents, a.currency)}</td>
                      <td>{results.length ? results.map(([k, one, many]) => plural(a.results[k], one, many)).join(" · ") : <span className={s.muted}>none</span>}</td>
                      <td className={s.num}>{per}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Section>
  );
}

const RUN_STATUS: Record<string, string> = { queued: "Queued", running: "Running…", done: "Done", empty: "Nothing found", failed: "Failed" };

function Runs({ runs }: { runs: Run[] }) {
  return (
    <Section id="runs" title="Runs" lead="Each crawl, Meta read and social read, with what it found and cost. No page content is kept.">
      {runs.length === 0 ? (
        <Empty>No runs yet. The first crawl starts when the owner tells us where they sell.</Empty>
      ) : (
        <div className={s.scroll}>
          <table className={`${s.table} ${s.runs}`}>
            <thead>
              <tr>
                <th scope="col" style={{ width: "14%" }}>Type</th>
                <th scope="col" style={{ width: "18%" }}>Started</th>
                <th scope="col" style={{ width: "30%" }}>Found</th>
                <th scope="col" style={{ width: "10%" }} className={s.num}>Cost</th>
                <th scope="col" style={{ width: "28%" }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => {
                const found =
                  r.type === "crawl"
                    ? [
                        r.pages_read != null ? plural(r.pages_read, "page") : null,
                        r.searches != null ? plural(r.searches, "search", "searches") : null,
                        r.facts_found != null ? plural(r.facts_found, "fact") : null,
                        r.assets_found ? plural(r.assets_found, "asset") : null,
                      ]
                    : r.type === "meta"
                      ? [
                          r.ad_accounts != null ? plural(r.ad_accounts, "ad account") : null,
                          r.ads != null ? plural(r.ads, "ad") : null,
                        ]
                      : [
                          r.accounts != null ? plural(r.accounts, "account") : null,
                          r.posts != null ? plural(r.posts, "post") : null,
                          r.credits != null ? plural(r.credits, "credit") : null,
                        ];
                const shown = found.filter(Boolean);
                return (
                  <tr key={`${r.type}:${r.id}`}>
                    <td>
                      {r.type === "crawl" ? "Crawl" : r.type === "meta" ? "Meta read" : "Social read"}
                      {r.type === "crawl" && r.attempt > 1 && <span className={s.muted}> · try {r.attempt}</span>}
                      {r.type !== "crawl" && r.trigger === "team" && <span className={s.muted}> · by team</span>}
                    </td>
                    <td>{dateTime(r.started_at ?? r.created_at)}</td>
                    <td>{shown.length ? shown.join(" · ") : "—"}</td>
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

const PLAN_STATUS: Record<string, string> = {
  queued: "Starting",
  running: "Running",
  waiting_owner: "Needs approval",
  done: "Approved",
  failed: "Stopped",
};

/** Ad-plan agent runs: each opens the run screen. Admins can start one. */
function AgentRuns({ c, admin }: { c: CompanyDetail; admin: boolean }) {
  const router = useRouter();
  const [runs, setRuns] = useState<PlanRun[] | null>(null);
  const [starting, setStarting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => {
    const res = await api<{ plan_runs: PlanRun[] }>(`/v1/team/companies/${encodeURIComponent(c.user_id)}/plan-runs`);
    if (res.ok) setRuns(res.data.plan_runs);
  }, [c.user_id]);
  useEffect(() => void load(), [load]);
  const live = runs?.some((r) => r.status === "queued" || r.status === "running") ?? false;
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => void load(), 4000);
    return () => clearInterval(timer);
  }, [live, load]);

  const start = async () => {
    setStarting(true);
    setNote(null);
    const res = await api<{ plan_run_id: string }>(`/v1/team/companies/${encodeURIComponent(c.user_id)}/plan-runs`, { method: "POST" });
    setStarting(false);
    if (res.ok) router.push(`/plan-runs/${encodeURIComponent(res.data.plan_run_id)}`);
    else setNote(res.error.message);
  };

  return (
    <Section id="agent-runs" title="Agent runs" lead="Each time the agents write and review ad plans for this company. A run writes plans only; it never changes ads.">
      {admin && c.business_id && (
        <div className={s.runButtons}>
          <div className={s.runButtonRow}>
            <button type="button" className={s.secondary} disabled={starting || live} onClick={start}>
              {starting && <Spinner />}
              Run agents
            </button>
          </div>
          {note ? (
            <p className={s.bad} role="status">{note}</p>
          ) : live ? (
            <p className={s.runNote} role="status">A run is going. Open it to follow along.</p>
          ) : null}
        </div>
      )}
      {runs === null ? null : runs.length === 0 ? (
        <Empty>No agent runs yet.</Empty>
      ) : (
        <div className={s.scroll}>
          <table className={`${s.table} ${s.runs}`}>
            <thead>
              <tr>
                <th scope="col" style={{ width: "24%" }}>Started</th>
                <th scope="col" style={{ width: "34%" }}>Step</th>
                <th scope="col" style={{ width: "14%" }} className={s.num}>Cost</th>
                <th scope="col" style={{ width: "28%" }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className={s.rowLink} onClick={() => router.push(`/plan-runs/${encodeURIComponent(r.id)}`)}>
                  <td>
                    <Link href={`/plan-runs/${encodeURIComponent(r.id)}`} className={s.rowName}>
                      {dateTime(r.started_at ?? r.created_at)}
                    </Link>
                  </td>
                  <td>
                    {r.step}. {STEPS[Math.min(5, Math.max(1, r.step)) - 1]!.short}
                  </td>
                  <td className={s.num}>{r.cost_usd != null ? usd(r.cost_usd) : "—"}</td>
                  <td>
                    {PLAN_STATUS[r.status] ?? r.status}
                    {r.status === "failed" && r.error && <span className={s.muted}> · {r.error.replace(/_/g, " ")}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
