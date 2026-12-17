import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "../Logo";
import { Check } from "../icons";
import s from "./landing.module.css";

// The public home page. Every number in the drawings is an example, and each drawing says so.

function Icon({ children, size = 14 }: { children: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

function TopBar() {
  return (
    <div className={s.barWrap}>
      <header className={s.bar}>
        <div className={s.barLeft}>
          <Link href="/" className={s.homeLink} aria-label="Thrive home">
            <Logo height={26} />
          </Link>
          <nav className={s.nav} aria-label="Sections">
            <a href="#how">How it works</a>
            <a href="#see">What you see</a>
            <a href="#control">Control</a>
            <a href="#faq">Questions</a>
          </nav>
        </div>
        <div className={s.barRight}>
          <Link href="/login" className={s.login}>
            Log in
          </Link>
          <Link href="/signup" className={s.primarySm}>
            Get started
          </Link>
        </div>
      </header>
    </div>
  );
}

/** Today's journal note, the first thing an owner sees each morning. */
function TodayNote() {
  return (
    <figure className={s.stage} style={{ margin: 0 }}>
      <div className={s.sheet}>
        <span className={s.kickerGreen}>
          <span className={s.dot} />
          Today · Mon
        </span>
        <p className={`serif ${s.sheetTitle}`}>Your Free quote ad works best.</p>
        <span className={s.small}>68% of the people who reached out came from it.</span>
        <div className={s.barsList}>
          <div className={s.barLine}>
            <span style={{ fontWeight: 500 }}>Free quote</span>
            <span className={s.track}>
              <span className={s.fill} style={{ width: "68%", background: "var(--green)" }} />
              68%
            </span>
          </div>
          <div className={s.barLine}>
            <span className={s.small}>Monthly plan</span>
            <span className={s.track}>
              <span className={s.fill} style={{ width: "25%", background: "var(--bar-green)" }} />
              25%
            </span>
          </div>
          <div className={s.barLine}>
            <span className={s.small}>Gift cards</span>
            <span className={s.track}>
              <span className={s.fill} style={{ width: "7%", background: "var(--bar)" }} />
              7%
            </span>
          </div>
        </div>
        <div className={s.rule} />
        <span className={s.ask}>Move $3 a day from Gift cards to Free quote?</span>
        <span className={s.small}>Same total spend.</span>
        <div className={s.pills} aria-hidden="true">
          <span className={s.pillGreen}>Approve</span>
          <span className={s.pillLine}>Not now</span>
        </div>
      </div>
      <figcaption className={s.stageNote}>
        <span>Your Journal, every morning</span>
        <span>Example</span>
      </figcaption>
    </figure>
  );
}

const STEPS = [
  ["Connect Facebook", "Pick your Page and ad account. Your account stays yours."],
  ["Thrive learns your business", "It looks you up online and finds every place people buy from you."],
  ["Set a weekly budget", "Any amount. Thrive never spends more."],
  ["Thrive runs your ads", "It builds them, watches them daily and moves money to what works."],
];

const PLACES: Array<[ReactNode, string, string]> = [
  [
    <Icon key="w">
      <circle cx="12" cy="12" r="10" />
      <line x1="2" y1="12" x2="22" y2="12" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </Icon>,
    "Website",
    "Quotes and orders",
  ],
  [
    <Icon key="i">
      <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
    </Icon>,
    "Instagram",
    "Direct messages",
  ],
  [
    <Icon key="c">
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </Icon>,
    "WhatsApp",
    "Chats",
  ],
  [
    <Icon key="b">
      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </Icon>,
    "Booking page",
    "Appointments",
  ],
  [
    <Icon key="m">
      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
      <line x1="3" y1="6" x2="21" y2="6" />
      <path d="M16 10a4 4 0 0 1-8 0" />
    </Icon>,
    "Marketplace",
    "Products",
  ],
  [
    <Icon key="p">
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
    </Icon>,
    "Phone",
    "Calls",
  ],
];

function Places() {
  return (
    <figure className={s.stage} style={{ margin: 0 }}>
      <div className={s.sheet}>
        <span className={s.kicker}>Where people buy from you</span>
        <ul className={s.places}>
          {PLACES.map(([icon, name, what]) => (
            <li key={name} className={s.place}>
              <span className={s.placeIcon}>{icon}</span>
              <span className={s.placeName}>
                <span style={{ fontWeight: 500 }}>{name}</span>
                <span className={s.tag}>{what}</span>
              </span>
              <span className={s.found}>
                <Check size={12} />
                Found
              </span>
            </li>
          ))}
        </ul>
      </div>
      <figcaption className={s.stageNote}>
        <span>Found during setup</span>
        <span>Example</span>
      </figcaption>
    </figure>
  );
}

const DAYS = [
  ["Today", "Your Free quote ad works best.", 1],
  ["Sun", "31 people reached out this week, 7 more than last.", 0.85],
  ["Sat", "We moved $3.60 from Gift cards to Free quote.", 0.7],
  ["Fri", "We paused an ad that brought no one in 5 days.", 0.55],
] as const;

function Journal() {
  return (
    <figure className={s.stage} style={{ margin: 0 }}>
      <div className={s.sheet}>
        {DAYS.map(([day, text, o]) => (
          <div key={day} className={s.day} style={{ opacity: o }}>
            <span className={s.dayName}>{day}</span>
            <span className={`serif ${s.dayText}`}>{text}</span>
          </div>
        ))}
      </div>
      <figcaption className={s.stageNote}>
        <span>Journal</span>
        <span>Example</span>
      </figcaption>
    </figure>
  );
}

const BEFORE = [38, 30, 44, 34];
const AFTER = [52, 66, 78, 96];

function Results() {
  return (
    <figure className={s.stage} style={{ margin: 0 }}>
      <div className={s.sheet}>
        <span className={s.kicker}>Is it working?</span>
        <div className={s.nums}>
          <div className={s.num}>
            <span className={`serif ${s.big}`}>31</span>
            <span className={s.small}>results a week, was 19</span>
          </div>
          <div className={s.num}>
            <span className={`serif ${s.big}`}>$2.70</span>
            <span className={s.small}>each, was $4.10</span>
          </div>
        </div>
        <div className={s.chart} aria-hidden="true">
          {BEFORE.map((h, i) => (
            <span key={`b${i}`} className={s.col} style={{ height: `${h}%`, background: "var(--bar)" }} />
          ))}
          {AFTER.map((h, i) => (
            <span key={`a${i}`} className={s.col} style={{ height: `${h}%`, background: i === AFTER.length - 1 ? "var(--green)" : "var(--bar-green)" }} />
          ))}
        </div>
        <div className={s.legend}>
          <span>Before Thrive</span>
          <span>With Thrive</span>
        </div>
      </div>
      <figcaption className={s.stageNote}>
        <span>Results</span>
        <span>Example</span>
      </figcaption>
    </figure>
  );
}

const ADS = [
  { head: "Free quote in 24 hours", cta: "Get a quote", bg: "#2f7d4f", ink: "#fff", on: true },
  { head: "Your first class is on us", cta: "Book now", bg: "#fff", ink: "var(--ink)", chip: "#f1f1ec", on: true },
  { head: "Gift cards, delivered today", cta: "Shop now", bg: "#efe8dc", ink: "var(--ink)", on: false },
  { head: "Plans from $19 a month", cta: "Learn more", bg: "#1c1c1c", ink: "#fff", on: true },
];

function Ads() {
  return (
    <figure className={s.stage} style={{ margin: 0 }}>
      <div className={s.ads}>
        {ADS.map((a) => (
          <div key={a.head} className={s.ad}>
            <div className={s.adArt} style={{ background: a.bg, color: a.ink }}>
              <p className={`serif ${s.adHead}`}>{a.head}</p>
              <span className={s.adCta} style={a.chip ? { background: a.chip } : undefined}>{a.cta}</span>
            </div>
            <div className={s.adMeta}>
              <span style={{ color: a.on ? "var(--ink)" : "var(--ink-muted)" }}>{a.on ? "Running" : "Paused"}</span>
              <span className={a.on ? s.switch : s.switchOff} aria-hidden="true" />
            </div>
          </div>
        ))}
      </div>
      <figcaption className={s.stageNote}>
        <span>Ads</span>
        <span>Example</span>
      </figcaption>
    </figure>
  );
}

const JARGON = [
  ["CTR 1.8%, CPM $7.40", "31 people tapped your ads this week."],
  ["Frequency 4.2", "Most people have seen your offer 4 times."],
  ["CPA $3.60, ad set 2", "Each booking costs $3.60. Quotes cost $1.20."],
  ["Learning limited", "Your new ad is still warming up. That's normal."],
];

const CONTROLS: Array<[ReactNode, string, string]> = [
  [
    <Icon key="1">
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </Icon>,
    "Your budget is the limit",
    "Thrive never spends more than the weekly amount you set.",
  ],
  [
    <Icon key="2">
      <rect x="6" y="4" width="4" height="16" />
      <rect x="14" y="4" width="4" height="16" />
    </Icon>,
    "Pause anytime",
    "One ad or everything, with one tap.",
  ],
  [<Check key="3" size={14} />, "Big changes wait for you", "New ads and budget moves ask for your yes first."],
  [
    <Icon key="4">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </Icon>,
    "Your account stays yours",
    "Ads run in your own Meta ad account. Leave whenever you like.",
  ],
];

const FAQ = [
  ["Who is Thrive for?", "Any business that runs online ads, or wants to. Services, shops, studios, clinics, online stores. If people buy from you, Thrive can bring more of them."],
  ["Which ads does Thrive run?", "Facebook and Instagram ads, from your own Meta ad account. More channels are on the way."],
  ["Do I need to know marketing?", "No. Thrive does the work and tells you what happened in plain words."],
  ["Can I stop anytime?", "Yes. Pause one ad or all of them whenever you want, and your budget is never exceeded."],
];

export function Landing() {
  return (
    <div className={s.page}>
      <TopBar />
      <main>
        <section className={s.wrap}>
          <div className={s.hero}>
            <div className={s.heroCopy}>
              <p className={s.eyebrow}>For any business that runs ads</p>
              <h1 className={`serif ${s.h1}`}>You run the business. Thrive runs the ads.</h1>
              <p className={s.lead}>Set a weekly budget. Thrive builds your Facebook and Instagram ads, keeps improving them, and tells you every morning what changed and why.</p>
              <div className={s.ctaRow}>
                <Link href="/signup" className={s.primary}>
                  Get started
                </Link>
                <span className={s.small}>Set up in minutes. Pause anytime.</span>
              </div>
            </div>
            <TodayNote />
          </div>
        </section>

        <section id="how" className={s.section} aria-labelledby="how-title">
          <div className={s.wrap}>
            <div className={s.sectionHead}>
              <h2 id="how-title" className={`serif ${s.h2}`}>Set it up once. Thrive does the rest.</h2>
            </div>
            <ol className={s.steps}>
              {STEPS.map(([title, text], i) => (
                <li key={title} className={s.step}>
                  <span className={s.stepNum}>{i + 1}</span>
                  <h3 className={s.stepTitle}>{title}</h3>
                  <p className={s.body}>{text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className={s.section} aria-labelledby="places-title">
          <div className={`${s.wrap} ${s.split}`}>
            <div className={s.splitCopy}>
              <h2 id="places-title" className={`serif ${s.h2}`}>Ads that send people where they already buy.</h2>
              <p className={s.body}>Thrive finds your website, Instagram, WhatsApp, booking page, marketplace listings and phone. Each ad points to the right one.</p>
            </div>
            <Places />
          </div>
        </section>

        <section id="see" className={s.section} aria-labelledby="see-title">
          <div className={s.wrap}>
            <div className={s.sectionHead}>
              <p className={s.eyebrow}>What you see</p>
              <h2 id="see-title" className={`serif ${s.h2}`}>Three screens. No dashboards.</h2>
            </div>
            <div className={s.features}>
              <div className={s.split}>
                <div className={s.splitCopy}>
                  <h3 className={`serif ${s.h3}`}>Journal</h3>
                  <p className={s.body}>A short note every day. What Thrive changed, why, and the few things that need your yes.</p>
                </div>
                <Journal />
              </div>
              <div className={s.splitFlip}>
                <div className={s.splitCopy}>
                  <h3 className={`serif ${s.h3}`}>Results</h3>
                  <p className={s.body}>Is it working? Results each week and what each one costs, next to before Thrive.</p>
                </div>
                <Results />
              </div>
              <div className={s.split}>
                <div className={s.splitCopy}>
                  <h3 className={`serif ${s.h3}`}>Ads</h3>
                  <p className={s.body}>Every ad Thrive made for you, in one place. Turn any of them off or on.</p>
                </div>
                <Ads />
              </div>
            </div>
          </div>
        </section>

        <section className={s.section} aria-labelledby="words-title">
          <div className={`${s.wrap} ${s.split}`}>
            <div className={s.splitCopy}>
              <h2 id="words-title" className={`serif ${s.h2}`}>No jargon.</h2>
              <p className={s.body}>Ad tools speak in acronyms. Thrive tells you what they mean for your business.</p>
            </div>
            <div className={s.jargon}>
              {JARGON.map(([old, plain]) => (
                <div key={old} className={s.jRow}>
                  <span className={s.jOld}>{old}</span>
                  <span className={`${s.small} ${s.jArrow}`} aria-hidden="true">
                    →
                  </span>
                  <span className={`serif ${s.jNew}`}>{plain}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="control" className={s.section} aria-labelledby="control-title">
          <div className={s.wrap}>
            <div className={s.sectionHead}>
              <h2 id="control-title" className={`serif ${s.h2}`}>You stay in control.</h2>
            </div>
            <ul className={s.controls}>
              {CONTROLS.map(([icon, title, text]) => (
                <li key={title} className={s.control}>
                  <span className={s.controlIcon}>{icon}</span>
                  <div>
                    <h3 className={s.controlTitle}>{title}</h3>
                    <p className={s.body}>{text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="faq" className={s.section} aria-labelledby="faq-title">
          <div className={s.wrap}>
            <div className={s.sectionHead}>
              <h2 id="faq-title" className={`serif ${s.h2}`}>Questions</h2>
            </div>
            <div className={s.faq}>
              {FAQ.map(([q, a]) => (
                <details key={q} className={s.qa}>
                  <summary>
                    {q}
                    <span className={s.plus}>
                      <Icon size={18}>
                        <line x1="12" y1="5" x2="12" y2="19" />
                        <line x1="5" y1="12" x2="19" y2="12" />
                      </Icon>
                    </span>
                  </summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className={`${s.wrap} ${s.closing}`} aria-labelledby="end-title">
          <h2 id="end-title" className={`serif ${s.h2}`}>Get back to your business.</h2>
          <p className={s.body}>Thrive handles the ads and keeps you posted.</p>
          <Link href="/signup" className={s.primary}>
            Get started
          </Link>
        </section>
      </main>
      <footer className={s.footer}>
        <div className={`${s.wrap} ${s.footerRow}`}>
          <Logo height={22} />
          <nav className={s.footLinks} aria-label="Footer">
            <Link href="/login">Log in</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/help">Help</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
