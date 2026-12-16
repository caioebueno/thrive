// Right-side art for sign in, sign up and check email. Decorative only.
const Lead = ({ children }: { children: string }) => (
  <p className="ttl" style={{ fontSize: 24, lineHeight: "32px" }}>{children}</p>
);
const Dot = () => <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--green)", display: "inline-block" }} />;

export function LoginArt() {
  const days = [
    { d: "Today", t: "Free quote is where your ads work best.", o: 1 },
    { d: "Sun", t: "31 results this week, 7 more than last.", o: 0.85 },
    { d: "Sat", t: "We moved $3.60 from Reviews to Free quote.", o: 0.6 },
    { d: "Fri", t: "Most results came from people 25 to 44.", o: 0.35 },
  ];
  return (
    <div className="art">
      <Lead>Today is always at the top. Scroll down for any earlier day.</Lead>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {days.map((x, i) => (
          <div key={x.d} className="art-tile" style={{ opacity: x.o, display: "flex", flexDirection: "column", gap: 8 }}>
            <span className="caption" style={{ display: "flex", gap: 8, alignItems: "center", color: i === 0 ? "var(--grey)" : undefined }}>
              {i === 0 && <Dot />}{x.d}
            </span>
            <span className="ttl" style={{ fontSize: 18, lineHeight: "26px" }}>{x.t}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SignupArt() {
  const bar = (l: string, p: number, strong: boolean) => (
    <div style={{ display: "grid", gridTemplateColumns: "104px 1fr", gap: 16, alignItems: "center", fontSize: 14 }}>
      <span style={{ color: strong ? "var(--ink)" : "var(--grey)" }}>{l}</span>
      <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span style={{ width: `${p}%`, height: 16, borderRadius: 4, background: strong ? "var(--green)" : "var(--green-tint)" }} />
        <span style={{ fontWeight: 500 }}>{p}%</span>
      </span>
    </div>
  );
  return (
    <div className="art">
      <Lead>Every morning, one clear note about your ads.</Lead>
      <div className="art-tile" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span className="caption" style={{ display: "flex", gap: 8, alignItems: "center" }}><Dot />Today · Mon</span>
          <span className="ttl" style={{ fontSize: 18, lineHeight: "26px" }}>Free quote is where your ads work best.</span>
          <span className="small">68% of your results came from it.</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {bar("Free quote", 68, true)}
          {bar("Monthly plan", 25, false)}
        </div>
        <div style={{ borderTop: "1px solid var(--line)", paddingTop: 20, display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ fontSize: 16, fontWeight: 600 }}>Move $3 a day from Reviews to Free quote</span>
          <span className="small">Same total spend.</span>
          <span style={{ display: "flex", gap: 8, marginTop: 12 }}>
            <span className="b bp" style={{ height: 32, padding: "0 14px", cursor: "default" }}>Approve</span>
            <span className="b bq" style={{ height: 32, padding: "0 14px", cursor: "default" }}>Not now</span>
          </span>
        </div>
      </div>
    </div>
  );
}

export function CheckArt() {
  const stat = (n: string, l: string) => (
    <div className="art-tile" style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4 }}>
      <span className="ttl" style={{ fontSize: 32, lineHeight: "40px" }}>{n}</span>
      <span className="small">{l}</span>
    </div>
  );
  const did = [
    ["Paused the Reviews ad that brought no results", "Tue · saved $4.40 a day"],
    ["Moved its money to Free quote", "Tue · same total"],
    ["Launched the Spring offer ad", "Thu · you approved it"],
  ];
  return (
    <div className="art">
      <Lead>You run the business. We run the ads.</Lead>
      <div style={{ display: "flex", gap: 12 }}>
        {stat("31", "results this week")}
        {stat("$5.60", "each, down from $7.10")}
      </div>
      <div className="art-tile" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <span className="caption">What we did this week</span>
        {did.map(([t, s]) => (
          <div key={t} style={{ display: "grid", gridTemplateColumns: "8px 1fr", gap: 12, alignItems: "baseline" }}>
            <Dot />
            <span style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: 16, lineHeight: "24px" }}>{t}</span>
              <span style={{ fontSize: 12, color: "var(--grey)" }}>{s}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
