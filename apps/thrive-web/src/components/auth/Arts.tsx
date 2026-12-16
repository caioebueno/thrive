import s from "./auth.module.css";

// The 4 right-side arts from the "Log in and sign up · right side" board. Example numbers.

function ArtMorning() {
  return (
    <div className={s.art}>
      <p className={`serif ${s.artTitle}`}>Every morning, one clear note about your ads.</p>
      <div className={s.panel}>
        <span className={s.kicker}>
          <span className={s.dot} />
          Today · Mon
        </span>
        <span className={`serif ${s.panelTitle}`}>Your Free quote ad works best.</span>
        <span className={s.muted}>68% of the people who reached out came from it.</span>
        <div className={s.bars}>
          <div className={s.barRow}>
            <span style={{ fontWeight: 500 }}>Free quote</span>
            <span className={s.barTrack}>
              <span className={s.bar} style={{ background: "var(--green)", width: "calc(100% - 52px)" }} />
              68%
            </span>
          </div>
          <div className={s.barRow}>
            <span style={{ color: "var(--ink-muted)" }}>Monthly plan</span>
            <span className={s.barTrack}>
              <span className={s.bar} style={{ background: "var(--green-soft)", width: "calc(37% - 52px)" }} />
              25%
            </span>
          </div>
        </div>
        <div className={s.rule} />
        <span style={{ fontWeight: 600 }}>Move $3 a day from Monthly plan to Free quote</span>
        <span className={s.muted}>Same total spend.</span>
        <div className={s.pills} aria-hidden="true">
          <span className={s.pill} style={{ background: "var(--green)", color: "var(--on-green)" }}>
            Approve
          </span>
          <span className={s.pill} style={{ border: "1px solid var(--field-border)" }}>
            Not now
          </span>
        </div>
      </div>
    </div>
  );
}

const FEED = [
  { day: "Today", title: "Your Free quote ad works best.", opacity: 1, dot: true },
  { day: "Sun", title: "31 people this week, 7 more than last.", opacity: 0.8 },
  { day: "Sat", title: "We moved $3.60 from Monthly plan to Free quote.", opacity: 0.6 },
  { day: "Fri", title: "5 of 6 results came from within a mile.", opacity: 0.35 },
];

function ArtFeed() {
  return (
    <div className={s.art}>
      <p className={`serif ${s.artTitle}`}>Today is always at the top. Scroll down for any earlier day.</p>
      <div className={s.feed}>
        {FEED.map((d) => (
          <div key={d.day} className={s.panel} style={{ opacity: d.opacity }}>
            <span className={s.kicker}>
              {d.dot && <span className={s.dot} />}
              {d.day}
            </span>
            <span className={`serif ${s.panelTitle}`}>{d.title}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

const JARGON = [
  ["CTR 1.8%, CPM $7.40", "31 people tapped your ads this week."],
  ["Frequency 4.2", "Most people have seen the Spring offer ad 4 times."],
  ["CPA $3.60 (ad set 2)", "Each Monthly plan result costs $3.60. Free quote costs $1.20."],
  ["Learning limited", "Your ads are still warming up. That is normal."],
];

function ArtPlainWords() {
  return (
    <div className={s.art}>
      <p className={`serif ${s.artTitle}`}>We turn ad jargon into plain words.</p>
      <div className={s.panel}>
        <div className={s.jargon}>
          {JARGON.map(([old, plain]) => (
            <div key={old} className={s.jargonRow}>
              <span className={s.jargonOld}>{old}</span>
              <span style={{ color: "var(--ink-muted)" }} aria-hidden="true">
                →
              </span>
              <span>{plain}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const DID = [
  ["Paused the Monthly plan ad that brought no results", "Tue · saved $4.40 a day"],
  ["Moved its money to Free quote", "Tue · same total"],
  ["Launched the Referral ad", "Thu · you approved it"],
];

function ArtHandled() {
  return (
    <div className={s.art}>
      <p className={`serif ${s.artTitle}`}>You run the business. We run the ads.</p>
      <div className={s.stats}>
        <div className={s.panel}>
          <span className={`serif ${s.bigNum}`}>31</span>
          <span className={s.muted}>people found you this week</span>
        </div>
        <div className={s.panel}>
          <span className={`serif ${s.bigNum}`}>$1.40</span>
          <span className={s.muted}>per person, down from $2.10</span>
        </div>
      </div>
      <div className={s.panel}>
        <span className={s.kicker}>What we did this week</span>
        <div className={s.did}>
          {DID.map(([what, when]) => (
            <div key={what} className={s.didRow}>
              <span className={s.dot} />
              <div>
                <span>{what}</span>
                <span className={s.muted}>{when}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export const ARTS = [ArtMorning, ArtFeed, ArtPlainWords, ArtHandled];

/** One art at random per request (the auth pages render dynamically). */
export function pickArt() {
  return ARTS[Math.floor(Math.random() * ARTS.length)] ?? ArtMorning;
}
