"use client";

import "rrweb/dist/style.css";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Replayer } from "rrweb";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { bytes, duration, source, type SiteEvent, type SiteVisit } from "@/lib/dataStores";
import { useTeam } from "@/lib/useTeam";
import { AlertCircle, ChevronLeft, Spinner } from "./icons";
import { TopBar } from "./TopBar";
import d from "./dataStores.module.css";
import s from "./team.module.css";

const EVENT: Record<SiteEvent["type"], string> = {
  page_view: "Opened page",
  click: "Clicked",
  rage_click: "Rage click",
  scroll: "Scrolled",
  form_submit: "Sent form",
  custom: "Event",
  error: "Error",
};

/** One visit: where it came from, what the visitor did, and the screen recording. */
export function VisitScreen({ storeId, visitId }: { storeId: string; visitId: string }) {
  const router = useRouter();
  const me = useTeam();
  const email = me?.email ?? null;
  const [visit, setVisit] = useState<SiteVisit | null>(null);
  const [events, setEvents] = useState<SiteEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const base = `/v1/team/data-stores/${encodeURIComponent(storeId)}/sessions/${encodeURIComponent(visitId)}`;

  useEffect(() => {
    if (!email) return;
    api<{ session: SiteVisit; events: SiteEvent[] }>(base).then((res) => {
      if (res.ok) {
        setVisit(res.data.session);
        setEvents(res.data.events);
      } else if (res.error.code === "not_signed_in") router.replace("/login?error=not_signed_in");
      else setError(res.error.message);
    });
  }, [email, base, router]);

  if (!email) return null;
  const start = visit ? new Date(visit.started_at).getTime() : 0;

  return (
    <div className={s.page}>
      <TopBar email={email} environment={me?.environment} />
      <main className={s.main}>
        <Link href={`/data-stores/${encodeURIComponent(storeId)}`} className={s.back}>
          <ChevronLeft />
          Visits
        </Link>
        {error && (
          <p className={s.error} role="alert">
            <AlertCircle /> {error}
          </p>
        )}
        {visit && (
          <>
            <div className={s.companyHead}>
              <h1 className={`serif ${s.pageTitle}`}>Visit on {dateTime(visit.started_at)}</h1>
              <p className={s.metaLine}>
                {[
                  source(visit),
                  [visit.device === "mobile" ? "Phone" : visit.device === "tablet" ? "Tablet" : "Computer", visit.browser, visit.os].filter(Boolean).join(", "),
                  visit.country,
                  duration(visit.duration_s),
                  `${visit.page_views} ${visit.page_views === 1 ? "page" : "pages"}`,
                  `${visit.clicks} clicks`,
                  `scrolled ${visit.max_scroll_pct}%`,
                  visit.conversions ? `${visit.conversions} conversion${visit.conversions === 1 ? "" : "s"}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <p className={`${s.metaLine} ${d.entry}`}>Landed on {visit.entry_url}</p>
            </div>

            <section className={s.section} aria-labelledby="recording">
              <div className={s.sectionHead}>
                <h2 id="recording" className={`serif ${s.sectionTitle}`}>
                  Recording
                </h2>
                <p className={s.sectionLead}>
                  {visit.recorded ? `${bytes(visit.recording_bytes)} saved. Inputs and anything marked private show as ***.` : "This visit wasn’t picked for a screen recording."}
                </p>
              </div>
              {visit.recorded && <Player url={`${base}/recording`} />}
            </section>

            <section className={s.section} aria-labelledby="timeline">
              <div className={s.sectionHead}>
                <h2 id="timeline" className={`serif ${s.sectionTitle}`}>
                  What happened
                </h2>
              </div>
              <div className={s.scroll}>
                <table className={`${s.table} ${d.timeline}`}>
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: "10%" }} className={s.num}>At</th>
                      <th scope="col" style={{ width: "14%" }}>What</th>
                      <th scope="col" style={{ width: "22%" }}>Page</th>
                      <th scope="col">Detail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((e, i) => (
                      <tr key={i}>
                        <td className={s.num}>{duration(Math.max(0, Math.round((new Date(e.at).getTime() - start) / 1000)))}</td>
                        <td className={e.type === "rage_click" || e.type === "error" ? s.bad : undefined}>
                          {EVENT[e.type]}
                          {e.conversion && <span className={d.conv}>Conversion</span>}
                        </td>
                        <td className={`${s.muted} ${d.path}`} title={e.path}>
                          {e.path.split("?")[0]}
                        </td>
                        <td>{detail(e)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {events.length === 0 && <p className={s.empty}>No events saved for this visit.</p>}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function detail(e: SiteEvent): string {
  switch (e.type) {
    case "page_view":
      return e.name ?? "";
    case "click":
    case "rage_click":
      return [e.text ? `“${e.text}”` : null, e.target].filter(Boolean).join(" · ");
    case "scroll":
      return `${e.value}% of the page`;
    case "form_submit":
      return e.name ?? e.target ?? "";
    case "custom":
      return [e.name, e.props && Object.keys(e.props).length ? JSON.stringify(e.props) : null].filter(Boolean).join(" ");
    case "error":
      return e.name ?? "";
  }
}

/** rrweb replay, scaled to the width of the page. */
function Player({ url }: { url: string }) {
  const box = useRef<HTMLDivElement>(null);
  const player = useRef<Replayer | null>(null);
  const [state, setState] = useState<"loading" | "playing" | "paused" | "ended" | "empty" | "error">("loading");
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    let live = true;
    let observer: ResizeObserver | null = null;
    (async () => {
      const res = await api<{ events: { type: number; timestamp: number; data?: { width?: number; height?: number } }[] }>(url);
      if (!live) return;
      if (!res.ok) return setState("error");
      const evs = res.data.events;
      if (evs.length < 2) return setState("empty");
      const { Replayer } = await import("rrweb");
      if (!live || !box.current) return;
      const r = new Replayer(evs as never, { root: box.current, skipInactive: true, showWarning: false, mouseTail: false });
      player.current = r;
      const meta = evs.find((e) => e.type === 4)?.data;
      const fit = () => {
        const el = box.current;
        const w = meta?.width ?? 1280;
        const h = meta?.height ?? 800;
        if (!el) return;
        const room = el.parentElement?.clientWidth ?? w;
        // Fits the width, and keeps a phone-sized recording under 720px tall.
        const scale = Math.min(1, room / w, Math.max(0.5, 720 / h));
        const wrap = el.querySelector<HTMLElement>(".replayer-wrapper");
        if (wrap) {
          wrap.style.transform = `scale(${scale})`;
          wrap.style.transformOrigin = "top left";
        }
        el.style.width = `${Math.round(w * scale)}px`;
        el.style.height = `${Math.round(h * scale)}px`;
      };
      fit();
      observer = new ResizeObserver(fit);
      if (box.current.parentElement) observer.observe(box.current.parentElement);
      r.on("finish", () => setState("ended"));
      r.play();
      setState("playing");
    })().catch(() => live && setState("error"));
    return () => {
      live = false;
      observer?.disconnect();
      player.current?.destroy();
      player.current = null;
    };
  }, [url]);

  const r = player.current;
  return (
    <div>
      <div className={d.playerTools}>
        <button
          type="button"
          className={s.secondary}
          disabled={!r}
          onClick={() => {
            if (!r) return;
            if (state === "playing") {
              r.pause();
              setState("paused");
            } else if (state === "ended") {
              r.play(0);
              setState("playing");
            } else {
              r.play(r.getCurrentTime());
              setState("playing");
            }
          }}
        >
          {state === "loading" && <Spinner />}
          {state === "playing" ? "Pause" : state === "ended" ? "Watch again" : "Play"}
        </button>
        <label className={s.sort}>
          Speed:
          <select
            value={speed}
            onChange={(e) => {
              const v = Number(e.target.value);
              setSpeed(v);
              r?.setConfig({ speed: v });
            }}
          >
            {[1, 2, 4, 8].map((v) => (
              <option key={v} value={v}>
                {v}×
              </option>
            ))}
          </select>
        </label>
        {state === "empty" && <span className={s.muted}>The recording has no frames yet.</span>}
        {state === "error" && <span className={s.bad}>We couldn’t load the recording. Refresh to try again.</span>}
      </div>
      <div ref={box} className={d.player} />
    </div>
  );
}
