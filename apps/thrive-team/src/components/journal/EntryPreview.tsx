import type { JournalEntry } from "@/lib/journal";
import { dayParts } from "@/lib/journal";
import { AdCardView, AdPreviewView, Blocks, MoneySplitView, TrendIcon } from "./Blocks";
import s from "./journal.module.css";
import r from "./review.module.css";

/** The entry drawn as the owner's journal draws it, with its buttons shown but not working. */
export function EntryPreview({ entry }: { entry: JournalEntry }) {
  const { weekday, date } = dayParts(entry.date);
  return (
    <div className={r.frame}>
      <section className={`${s.day} ${r.day}`}>
        <div className={`${s.when} ${r.when}`}>
          <span className={s.weekday}>{weekday}</span>
          <span className={s.date}>{date}</span>
        </div>
        <div className={s.entry}>
          <div className={s.head}>
            <h2 className={s.title}>{entry.title}</h2>
            <p className={s.summary}>{entry.summary}</p>
          </div>
          {entry.for_you.length > 0 && (
            <div className={s.list}>
              <span className={s.label}>For you</span>
              {entry.for_you.map((a) => (
                <div key={a.id} className={s.action}>
                  {a.urgent ? (
                    <span className={`${s.mark} ${s.markUrgent}`} aria-label="Needs the owner">
                      !
                    </span>
                  ) : (
                    <span className={s.mark} aria-label="Suggestion">
                      <TrendIcon />
                    </span>
                  )}
                  <div className={s.actionBody}>
                    <span className={s.actionTitle}>{a.title}</span>
                    <span className={s.reason}>{a.reason}</span>
                    {a.preview?.type === "money_split" && (
                      <div style={{ marginTop: 8 }}>
                        <MoneySplitView block={a.preview} inAction />
                      </div>
                    )}
                    {a.preview?.type === "ad_card" && <AdCardView block={a.preview} />}
                    {a.preview?.type === "ad_preview" && <AdPreviewView block={a.preview} />}
                    <div className={s.buttons} aria-hidden="true">
                      <span className={`${s.b} ${s.bp}`}>{a.approve_label}</span>
                      {a.skip_label && <span className={`${s.b} ${s.bq}`}>{a.skip_label}</span>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          <Blocks blocks={entry.blocks} />
        </div>
      </section>
    </div>
  );
}
