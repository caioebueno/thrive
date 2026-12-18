// Copied from thrive-web/src/components/journal/Blocks.tsx so the team sees entries exactly as owners do. Keep the two in step.
import type { ReactNode } from "react";
import { formatMoney, moneyFormat } from "@/lib/money";
import type { AdCard, AdStatus, Block, Callout, MoneySplit, Tone } from "@/lib/journal";
import s from "./journal.module.css";

// One component per journal block, drawn as in the Journal elements board. Every block takes the entry's width.

const GREEN = "var(--green)";
const SOFT = "#c9dfd1";
const GREY = "#e8e8e2";

function Svg({ size = 16, children }: { size?: number; children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export const TrendIcon = () => (
  <Svg size={14}>
    <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
    <polyline points="17 6 23 6 23 12" />
  </Svg>
);

export const CheckIcon = ({ size = 12 }: { size?: number }) => (
  <Svg size={size}>
    <polyline points="20 6 9 17 4 12" />
  </Svg>
);

const ImageIcon = () => (
  <Svg size={20}>
    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
    <circle cx="8.5" cy="8.5" r="1.5" />
    <polyline points="21 15 16 10 5 21" />
  </Svg>
);

const RESULT_ICON: Record<string, ReactNode> = {
  orders: (
    <Svg>
      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
      <line x1="3" y1="6" x2="21" y2="6" />
      <path d="M16 10a4 4 0 0 1-8 0" />
    </Svg>
  ),
  calls: (
    <Svg>
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
    </Svg>
  ),
  messages: (
    <Svg>
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </Svg>
  ),
  bookings: (
    <Svg>
      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </Svg>
  ),
  visits: (
    <Svg>
      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
      <circle cx="12" cy="10" r="3" />
    </Svg>
  ),
};

function money(amount: number, currency: string): string {
  const f = moneyFormat(currency);
  return formatMoney(Math.round(amount * 10 ** f.digits), f);
}

function Figure({ caption, children }: { caption?: string; children: ReactNode }) {
  return (
    <figure className={s.figure}>
      <div>{children}</div>
      {caption && <figcaption className={s.caption}>{caption}</figcaption>}
    </figure>
  );
}

function Callouts({ items }: { items: Callout[] }) {
  if (items.length === 0) return null;
  return (
    <div className={s.callouts}>
      {items.map((c) => (
        <div key={c.value + c.label} className={s.stat}>
          <span className={s.big}>{c.value}</span>
          <span className={s.muted}>{c.label}</span>
        </div>
      ))}
    </div>
  );
}

const TONE: Record<Tone, { background: string; color: string }> = {
  strong: { background: GREEN, color: "#fff" },
  soft: { background: SOFT, color: "var(--ink)" },
  plain: { background: GREY, color: "var(--ink)" },
  muted: { background: GREY, color: "var(--ink-muted)" },
};

/** Daily money as bars split between ads or times. Used as a block and inside a For you action. */
export function MoneySplitView({ block, inAction = false }: { block: MoneySplit; inAction?: boolean }) {
  const body = (
    <div className={s.split}>
      {block.rows.map((row, i) => {
        const total = row.parts.reduce((n, p) => n + p.amount, 0) || 1;
        return (
          <div key={row.label + i} style={{ display: "contents" }}>
            <div className={s.splitRow}>
              <span className={s.muted}>{row.label}</span>
              <div className={s.splitParts}>
                {row.parts.map((p) => {
                  const amount = money(p.amount, block.currency);
                  const thin = p.amount / total < 0.12;
                  // Roughly how wide the full words are, rounded up to 20px; the CSS shows them only when the slice is that wide.
                  const need = Math.min(240, Math.ceil(((p.name.length + amount.length + 1) * 8) / 20) * 20);
                  return (
                    <span key={p.name} className={s.part} data-need={need} style={{ flex: Math.max(p.amount, 0.0001), ...TONE[p.tone] }} title={`${p.name} ${amount}`}>
                      {/* A narrow slice (on a phone, or a thin share) only has room for its amount. */}
                      {!thin && <span className={s.partFull}>{`${p.name} ${amount}`}</span>}
                      <span className={thin ? undefined : s.partShort}>{amount}</span>
                    </span>
                  );
                })}
              </div>
            </div>
            {i === 0 && block.note && <span className={s.splitNote}>{block.note}</span>}
          </div>
        );
      })}
      {inAction && block.caption && <span className={s.splitNote}>{block.caption}</span>}
    </div>
  );
  return inAction ? body : <Figure caption={block.caption}>{body}</Figure>;
}

const STATUS: Record<AdStatus, string> = {
  running: "Running",
  paused: "Paused",
  in_review: "In review",
  rejected: "Rejected",
  ended: "Ended",
};

function Thumb({ url, size }: { url?: string; size: number }) {
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={s.thumb} src={url} alt="" width={size} height={size} style={{ width: size, height: size }} />;
  }
  return (
    <span className={s.thumb} style={{ width: size, height: size }}>
      <ImageIcon />
    </span>
  );
}

export function AdCardView({ block }: { block: AdCard }) {
  return (
    <div className={s.adCard}>
      <Thumb url={block.image_url} size={80} />
      <div className={s.stack} style={{ flex: 1, gap: 4 }}>
        <div className={s.adName}>
          {block.name}
          <span className={`${s.badge} ${block.status === "running" ? s.badgeOn : ""}`}>{STATUS[block.status]}</span>
        </div>
        {block.detail && <span className={s.muted}>{block.detail}</span>}
      </div>
      {block.stats.length > 0 && (
        <div className={s.adStats}>
          {block.stats.map((c) => (
            <div key={c.label} className={s.stack}>
              <span style={{ fontSize: 16, fontWeight: 500 }}>{c.value}</span>
              <span className={s.caption}>{c.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const hourLabel = (h: number) => String(h % 12 === 0 ? 12 : h % 12);

function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case "text":
      return (
        <div className={s.text}>
          {block.heading && <h3 className={s.h3}>{block.heading}</h3>}
          {block.body && <p className={s.p}>{block.body}</p>}
          {block.items && (
            <ul className={s.ul}>
              {block.items.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          )}
        </div>
      );

    case "note":
      return (
        <div className={s.note}>
          <span className={s.noteIcon}>
            <Svg>
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </Svg>
          </span>
          <p className={s.p}>{block.text}</p>
        </div>
      );

    case "numbers":
      return (
        <Figure caption={block.caption}>
          <div className={s.numbers}>
            {block.items.map((n) => (
              <div key={n.label} className={s.stat}>
                <span className={s.big}>{n.value}</span>
                <span className={s.muted}>{n.label}</span>
                {n.change && (
                  <span className={`${s.change} ${n.change.good ? s.good : ""}`}>
                    {n.change.direction === "up" && (
                      <Svg size={14}>
                        <line x1="12" y1="19" x2="12" y2="5" />
                        <polyline points="5 12 12 5 19 12" />
                      </Svg>
                    )}
                    {n.change.direction === "down" && (
                      <Svg size={14}>
                        <line x1="12" y1="5" x2="12" y2="19" />
                        <polyline points="19 12 12 19 5 12" />
                      </Svg>
                    )}
                    {n.change.text}
                  </span>
                )}
              </div>
            ))}
          </div>
        </Figure>
      );

    case "results_by_type": {
      const most = Math.max(1, ...block.rows.map((r) => r.count));
      return (
        <Figure caption={block.caption}>
          <div className={s.resultRows}>
            {block.rows.map((r) => (
              <div key={r.kind + r.label} className={s.resultRow}>
                <span className={s.dot32}>{RESULT_ICON[r.kind]}</span>
                <div className={s.stack}>
                  <span style={{ fontSize: 16, fontWeight: 500 }}>{r.label}</span>
                  {r.detail && <span className={s.caption}>{r.detail}</span>}
                </div>
                <div className={s.track}>
                  <div className={s.fill} style={{ width: `${(r.count / most) * 66}%` }} />
                </div>
                <span className={s.count}>{r.count}</span>
              </div>
            ))}
          </div>
        </Figure>
      );
    }

    case "side_by_side":
      return (
        <div className={s.pair}>
          {[block.left, block.right].map((side, i) => (
            <div key={side.label + i} className={`${s.side} ${i === 1 ? s.sideNew : ""}`}>
              <span className={s.label}>{side.label}</span>
              {side.rows.map((r) => (
                <div key={r.label} className={s.kv}>
                  <span>{r.label}</span>
                  <span>{r.value}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      );

    case "bars_by_day": {
      const top = Math.max(1, ...block.days.flatMap((d) => [d.value, d.previous ?? 0]));
      const h = (v: number) => `${Math.max(2, (v / top) * 105)}px`;
      const hasPrevious = block.days.some((d) => d.previous !== undefined);
      return (
        <Figure caption={block.caption}>
          <div className={s.chart}>
            <div className={`${s.bars} ${s.barsDay}`} role="img" aria-label={block.days.map((d) => `${d.label} ${d.value}`).join(", ")}>
              {block.days.map((d) => (
                <div key={d.label} className={s.col}>
                  <div className={s.plot}>
                    {d.previous !== undefined && <span className={s.bar} style={{ width: 16, height: h(d.previous), background: GREY }} />}
                    <span className={s.bar} style={{ width: 16, height: h(d.value), background: d.best ? GREEN : SOFT }} />
                  </div>
                  <span className={s.tick}>{d.label}</span>
                </div>
              ))}
            </div>
            <Callouts items={block.callouts} />
          </div>
          {hasPrevious && block.legend && (
            <div className={s.legend}>
              <span>
                <span className={s.key} style={{ background: SOFT }} />
                {block.legend.current}
              </span>
              <span>
                <span className={s.key} style={{ background: GREY }} />
                {block.legend.previous}
              </span>
            </div>
          )}
        </Figure>
      );
    }

    case "bars_by_hour": {
      const top = Math.max(1, ...block.hours.map((x) => x.value));
      return (
        <Figure caption={block.caption}>
          <div className={s.chart}>
            <div>
              <div className={s.bars} role="img" aria-label={block.hours.map((x) => `${hourLabel(x.hour)}${x.hour < 12 ? "am" : "pm"}: ${x.value}`).join(", ")}>
                {block.hours.map((x) => (
                  <div key={x.hour} className={s.col}>
                    <div className={s.plot}>
                      <span
                        className={s.bar}
                        style={{ width: "70%", height: `${Math.max(2, (x.value / top) * 117)}px`, background: x.tone === "strong" ? GREEN : x.tone === "soft" ? SOFT : GREY }}
                      />
                    </div>
                    <span className={s.tick}>{hourLabel(x.hour)}</span>
                  </div>
                ))}
              </div>
              <div className={s.parts} aria-hidden="true">
                <span>Morning</span>
                <span>Afternoon</span>
                <span>Night</span>
              </div>
            </div>
            <Callouts items={block.callouts} />
          </div>
        </Figure>
      );
    }

    case "money_split":
      return <MoneySplitView block={block} />;

    case "progress": {
      const pct = Math.min(100, Math.round((block.spent / block.total) * 100));
      return (
        <Figure caption={block.caption}>
          <div className={s.progressHead}>
            <span style={{ fontSize: 16, fontWeight: 500 }}>
              {money(block.spent, block.currency)} of {money(block.total, block.currency)}
            </span>
            {block.note && <span className={s.muted}>{block.note}</span>}
          </div>
          <div className={s.progressTrack} role="img" aria-label={`${pct}% spent`}>
            <div className={s.fill} style={{ width: `${pct}%`, borderRadius: 0 }} />
          </div>
        </Figure>
      );
    }

    case "shares": {
      const most = Math.max(...block.rows.map((r) => r.percent));
      return (
        <Figure caption={block.caption}>
          <div className={s.split} style={{ paddingTop: 8 }}>
            {block.rows.map((r) => (
              <div key={r.label} className={s.shareRow}>
                <span>{r.label}</span>
                <div className={s.shareTrack}>
                  <div className={s.fill} style={{ width: `${r.percent}%`, borderRadius: 6, background: r.percent === most ? GREEN : SOFT }} />
                </div>
                <span className={s.right} style={{ color: "var(--ink-muted)" }}>
                  {Math.round(r.percent)}%
                </span>
              </div>
            ))}
          </div>
        </Figure>
      );
    }

    case "ad_card":
      return <AdCardView block={block} />;

    case "ad_ranking":
      return (
        <Figure caption={block.caption}>
          <div role="table" aria-label="Ads by what each result cost">
            <div role="row" className={`${s.rank} ${s.rankHead}`}>
              <span role="columnheader">
                <span className="sr-only">Rank</span>
              </span>
              <span role="columnheader">
                <span className="sr-only">Picture</span>
              </span>
              <span role="columnheader">Ad</span>
              <span role="columnheader" className={s.right}>
                Results
              </span>
              <span role="columnheader" className={s.right}>
                Cost each
              </span>
            </div>
            {block.rows.map((r, i) => (
              <div role="row" key={r.name + i} className={`${s.rank} ${s.rankRow}`}>
                <span role="cell" className={s.muted}>
                  {i + 1}
                </span>
                <span role="cell">
                  <Thumb url={r.image_url} size={40} />
                </span>
                <span role="cell" className={s.adName}>
                  {r.name}
                  {r.status && r.status !== "running" && <span className={s.badge}>{STATUS[r.status]}</span>}
                </span>
                <span role="cell" className={s.right}>
                  {r.results}
                </span>
                <span role="cell" className={s.right}>
                  {r.cost_each ?? "—"}
                </span>
              </div>
            ))}
          </div>
        </Figure>
      );

    case "timeline":
      return (
        <div>
          {block.events.map((e, i) => {
            const last = i === block.events.length - 1;
            return (
              <div key={e.time + e.text} className={s.event}>
                <span className={s.eventTime}>{e.time}</span>
                <div className={s.rail} aria-hidden="true">
                  <span className={s.railDot} />
                  {!last && <span className={s.railLine} />}
                </div>
                <span className={s.eventText} style={last ? { paddingBottom: 0 } : undefined}>
                  {e.text}
                </span>
              </div>
            );
          })}
        </div>
      );

    case "what_we_did":
      return (
        <div className={s.list}>
          <span className={s.label}>What we did</span>
          <span className={s.sub}>Already done.</span>
          {block.items.map((d) => (
            <div key={d.title} className={s.did}>
              <span className={s.tickMark}>
                <CheckIcon />
              </span>
              <div className={s.stack} style={{ flex: 1 }}>
                <span style={{ fontSize: 16, fontWeight: 500 }}>{d.title}</span>
                {d.detail && <span className={s.muted}>{d.detail}</span>}
              </div>
            </div>
          ))}
        </div>
      );

    default:
      // A block this version of the page doesn't know yet: leave it out rather than break the day.
      return null;
  }
}

export function Blocks({ blocks }: { blocks: Block[] }) {
  return (
    <>
      {blocks.map((b, i) => (
        <BlockView key={i} block={b} />
      ))}
    </>
  );
}
