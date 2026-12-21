import { StepTabs } from "@/components/StepTabs";
import { APP_URL } from "@/lib/links";

export default function Home() {
  return (
    <>
      <header className="bar">
        <a className="logo" href="/" aria-label="Thrive home">Thr<i>ı</i>ve</a>
        <nav className="nav" aria-label="Sections"><a href="#how">How it works</a><a href="#learn">Testing</a><a href="#journal">Daily journal</a><a href="#compare">Compare</a><a href="/pricing">Pricing</a><a href="#faq">Questions</a></nav>
        <div className="right"><a href={`${APP_URL}/login`}>Log in</a><a className="btn" href={`${APP_URL}/signup`}>Get my ads running</a></div>
      </header>
      
      <main className="wrap" id="top">
        <div className="hero">
          <div>
            <p className="kicker">Your AI ad agency</p>
            <h1 className="serif">More customers from your ads. <span>Without running them yourself.</span></h1>
            <p className="sub">Thrive is an AI ad agency. It builds, tests and improves your Facebook and Instagram ads every day, records what each one brings in, and tells you each morning.</p>
            <a className="btn big" href={`${APP_URL}/signup`}>Get my ads running</a>
            <p className="fine">30 days free, then $49 a month. No contract.</p>
            <p className="fine trust"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>Connects through Facebook's own login. Your account stays yours.</p>
          </div>
          <div>
            <div className="scene" role="img" aria-label="Example of Thrive's morning note: what the ads brought in yesterday, and one change waiting for approval">
              <div className="slab s1"></div><div className="slab s2"></div><div className="slab s3"></div>
              <div className="win">
                <div className="chrome"><span></span><span></span><span></span></div>
                <div className="wbody">
                  <span className="meta"><b></b>Today, 7:00 AM · Lumen Supply</span>
                  <p className="wt serif">Your best-seller ad brought in 14 sales yesterday</p>
                  <div className="got"><div><b>14</b>sales</div><div><b>$2.70</b>per sale</div><div><b>$38</b>spent</div></div>
                  <p className="wp">Most came from Instagram, so tomorrow more of your budget goes to that ad.</p>
                  <div className="ask">
                    <strong>Test a weekend offer ad? Same weekly budget.</strong>
                    <div className="pills" aria-hidden="true"><span className="pill go">Approve</span><span className="pill">Not now</span></div>
                  </div>
                </div>
              </div>
              <div className="ad" aria-hidden="true">
                <div className="adtop"><span className="av">L</span><span><b>Lumen Supply</b><br /><span className="small" style={{ fontSize: "13px" }}>Sponsored</span></span></div>
                <div className="adimg"><p>Free shipping on your first order this week</p></div>
                <div className="adcta"><span>Shop now</span><span>›</span></div>
              </div>
            </div>
            <p className="ex">Example business and numbers</p>
          </div>
        </div>
      
        <div className="who" aria-label="How Thrive improves your ads">How Thrive gets better every week: <span>Tests every ad</span><span>Records every result</span><span>Keeps what works</span><span>Stops what doesn't</span></div>
      
        <section id="how">
          <h2 className="serif">It does what an ad agency does, every day</h2>
          <p className="lead">You set a weekly budget once. Thrive handles the rest and shows its work.</p>
          <div className="cols">
            <nav className="tabs" aria-label="Steps"><a href="#setup" className="on">Setting up</a><a href="#daily">Every day</a><a href="#weekly">Every week</a></nav>
            <div>
              <article className="step" id="setup">
                <h3 className="serif">Ads that lead to a sale</h3>
                <p>Thrive looks your business up and finds where people already buy from you. Each ad sends them straight there.</p>
                <div className="frame f1"><div className="win"><div className="chrome"><span></span><span></span><span></span></div><div className="wbody">
                  <p className="wt serif" style={{ marginBottom: "12px" }}>Where people buy from you</p>
                  <div className="row"><span className="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-12.2 7.6L3 21l1.9-5.7A8.4 8.4 0 1 1 21 11.5z" /></svg></span><span>Website<br /><span className="small">Checkout</span></span><span className="ok">✓ Found</span></div>
                  <div className="row"><span className="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg></span><span>WhatsApp<br /><span className="small">Messages</span></span><span className="ok">✓ Found</span></div>
                  <div className="row"><span className="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" /></svg></span><span>Phone<br /><span className="small">Calls</span></span><span className="ok">✓ Found</span></div>
                  <div className="row"><span className="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><line x1="2" y1="12" x2="22" y2="12" /><path d="M12 2a15 15 0 0 1 0 20a15 15 0 0 1 0-20" /></svg></span><span>Instagram<br /><span className="small">Direct messages</span></span><span className="ok">✓ Found</span></div>
                </div></div></div>
              </article>
              <article className="step" id="daily">
                <h3 className="serif">It does the work</h3>
                <p>Thrive makes the ads, watches them and moves money to what brings people in. Nothing big changes without your yes.</p>
                <div className="frame f2"><div className="win"><div className="chrome"><span></span><span></span><span></span></div><div className="wbody">
                  <p className="wt serif" style={{ marginBottom: "12px" }}>What Thrive did today</p>
                  <div className="done"><span className="chk"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg></span><span>Paused an ad that brought no one in 5 days<br /><span className="small">Saved $4 a day</span></span></div>
                  <div className="done"><span className="chk"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg></span><span>Moved that money to the best-seller ad<br /><span className="small">Same total budget</span></span></div>
                  <div className="done"><span className="chk"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg></span><span>Launched the weekend offer test<br /><span className="small">You approved it</span></span></div>
                </div></div></div>
              </article>
              <article className="step" id="weekly">
                <h3 className="serif">You always know if it's working</h3>
                <p>Each week: the customers your ads brought, what each one cost, and how that compares with before Thrive.</p>
                <div className="frame f3"><div className="win"><div className="chrome"><span></span><span></span><span></span></div><div className="wbody">
                  <span className="small">This week</span>
                  <p className="num serif">71 sales</p>
                  <span className="small">$3.10 each</span>
                  <div className="cmp">
                    <div><span className="small">Before Thrive</span><i style={{ width: "59%", background: "#e8e8e2" }}>42</i></div>
                    <div><span className="small">With Thrive</span><i style={{ width: "100%", background: "var(--green)", color: "#fff" }}>71</i></div>
                  </div>
                </div></div></div>
              </article>
              <p className="ex">All numbers are examples.</p>
            </div>
          </div>
        </section>
      
      </main>

      <section className="lab" id="learn">
        <div className="wrap">
          <p className="kicker">Tested, not guessed</p>
          <h2 className="serif">It tests, measures and learns from every ad</h2>
          <p className="lead">Thrive records how every ad does and runs small tests on purpose, so your results get better over time instead of staying a guess.</p>
          <div className="duel" role="img" aria-label="Example test: two versions of one ad ran for 7 days on the same budget. The lifestyle photo got sales for $2.80 each against $4.10 for the product-only photo, so Thrive kept it">
            <div className="vcard lose">
              <div className="vh"><b>Version A · Product-only photo</b><span>7 days</span></div>
              <div className="vimg a">Free shipping on your first order</div>
              <span className="badge off">Stopped</span>
              <div className="vstats"><div><b>$4.10</b>per sale</div><div><b>9</b>sales</div><div><b>$37</b>spent</div></div>
            </div>
            <div className="vsx" aria-hidden="true">vs</div>
            <div className="vcard win3">
              <div className="vh"><b>Version B · Lifestyle photo</b><span>7 days</span></div>
              <div className="vimg b">Free shipping on your first order</div>
              <span className="badge">Winner · gets the budget</span>
              <div className="vstats"><div><b>$2.80</b>per sale</div><div><b>13</b>sales</div><div><b>$36</b>spent</div></div>
            </div>
          </div>
          <p className="ex">Example test and numbers. Same budget, same week, one change.</p>
          <ol className="loop">
            <li><h3>Test</h3><p>Two photos, offers or headlines run side by side on the same budget, so the result is fair.</p></li>
            <li><h3>Record</h3><p>Taps, sales, leads and messages for every ad, and what each customer cost.</p></li>
            <li><h3>Keep what works</h3><p>The winner gets the budget. The other one stops, so no more money goes to it.</p></li>
            <li><h3>Start smarter</h3><p>What each test teaches shapes every ad after it. You can read it all in your Journal.</p></li>
          </ol>
        </div>
      </section>

      <div className="wrap">
        <section id="journal" style={{ borderTop: 0 }}>
          <h2 className="serif">Every morning, a note on how your ads did</h2>
          <p className="lead">Thrive writes in your Journal every day, in plain words. Read it with your morning coffee, or skip a day and catch up later.</p>
          <div className="jr">
            <ol className="jpts">
              <li><span className="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3v18h18" /><path d="m7 15 4-4 3 3 6-6" /></svg></span><div><h3>What your ads brought in</h3><p>Sales, leads and messages from yesterday, and what each one cost.</p></div></li>
              <li><span className="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg></span><div><h3>What Thrive changed, and why</h3><p>Every pause, new ad and budget move, with the reason behind it.</p></div></li>
              <li><span className="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 8v4" /><path d="M12 16h.01" /></svg></span><div><h3>What needs your yes</h3><p>Bigger changes wait for you. Approve or say not now in one tap.</p></div></li>
              <li><span className="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg></span><div><h3>A weekly look back</h3><p>Every Sunday: customers this week, cost per customer, and how it compares.</p></div></li>
            </ol>
            <div>
              <div className="frame f4" role="img" aria-label="Example Journal with four daily entries for an example business"><div className="win"><div className="chrome"><span></span><span></span><span></span></div><div className="wbody">
                <div className="jhead"><p className="wt serif">Journal</p><span className="small">Lumen Supply</span></div>
                <div className="je"><time>Today<br /> 7:00 AM</time><div><b>Your best-seller ad brought in 14 sales</b><span>Most came from Instagram, so more of today's budget goes to that ad.</span><span className="tag">Needs your yes: weekend offer test</span></div></div>
                <div className="je"><time>Yesterday</time><div><b>Paused an ad that brought no one in</b><span>Its $4 a day moved to the best-seller ad. Same total budget.</span></div></div>
                <div className="je"><time>Monday</time><div><b>Test finished: lifestyle photo won</b><span>It cost $2.80 a sale against $4.10, so the product-only photo stopped.</span></div></div>
                <div className="je"><time>Sunday</time><div><b>This week: 71 sales, $3.10 each</b><span>Up from 42 sales the week before Thrive.</span></div></div>
              </div></div></div>
              <p className="ex" style={{ marginTop: "16px" }}>Example business and numbers</p>
            </div>
          </div>
        </section>
        <section>
          <h2 className="serif">You stay in control of your account and your money</h2>
          <p className="lead">Thrive works inside your own Facebook ad account, with your budget and your approval.</p>
          <div className="ctl"><div><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><h3 className="serif">Your yes first</h3><p>New ads and budget moves wait for one tap from you.</p></div><div><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" /></svg><h3 className="serif">Pause anytime</h3><p>Stop every ad in one tap. No contract, no notice period.</p></div><div><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></svg><h3 className="serif">Ad money goes to Meta</h3><p>You pay for ads directly on your own account. Thrive never holds your ad budget.</p></div><div><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" /></svg><h3 className="serif">Your ad account stays yours</h3><p>Ads run in your own Facebook ad account. Everything Thrive made stays there if you leave.</p></div><div><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 2 4 6v6c0 5 3.4 8.7 8 10 4.6-1.3 8-5 8-10V6z" /></svg><h3 className="serif">Only the access it needs</h3><p>Thrive only asks Facebook for permission to manage your ads.</p></div><div><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg><h3 className="serif">Access stored encrypted</h3><p>Your Facebook connection is encrypted, and you can remove it anytime from Facebook settings.</p></div></div>
        </section>
      
      </div>

      <section className="vs" id="compare">
        <div className="wrap">
          <h2 className="serif">Agency help, without the agency bill</h2>
          <p className="lead">Three ways to run your ads. Only one does the work and tells you every day what it did.</p>
          <div className="grid3">
            <div className="opt">
              <h3 className="serif">Doing it yourself</h3>
              <dl><div><dt>Who does the work</dt><dd>You, in Ads Manager, after hours</dd></div><div><dt>How you hear about it</dt><dd>You dig through the numbers</dd></div><div><dt>Cost</dt><dd>Your evenings</dd></div></dl>
            </div>
            <div className="opt">
              <h3 className="serif">A typical agency</h3>
              <dl><div><dt>Who does the work</dt><dd>An account manager, between other clients</dd></div><div><dt>How you hear about it</dt><dd>A monthly report full of acronyms</dd></div><div><dt>Cost</dt><dd>About $500 to $3,000+ a month in fees, often with a contract</dd></div></dl>
            </div>
            <div className="opt us">
              <h3 className="serif">Thrive</h3>
              <dl><div><dt>Who does the work</dt><dd>Thrive, every day</dd></div><div><dt>How you hear about it</dt><dd>One plain note each morning</dd></div><div><dt>Cost</dt><dd>$49 a month, plus the ad budget you choose. 30 days free, no contract. <a href="/pricing" style={{ color: "#fff" }}>See pricing</a></dd></div></dl>
            </div>
          </div>
          <p className="ex">Agency fee range: Fit Small Business, 2026 roundup of Facebook ad management services.</p>
        </div>
      </section>
      
      <div className="wrap">
        <section id="faq" className="faq">
          <h2 className="serif">Questions</h2>
          <div>
            <details><summary>Is Thrive an agency or an app?</summary><p>Both. It does the work an ad agency does, building, running and improving your ads, and you see it all in a simple app. AI is what lets it work on your ads every day for a fraction of an agency's fee.</p></details>
            <details><summary>Do I need to know anything about ads?</summary><p>No. You tell Thrive your weekly budget and approve the few changes it suggests. Every note is written in plain words.</p></details>
            <details><summary>What does Thrive record about my ads?</summary><p>How each ad does: taps, sales, leads, messages and what each one cost, plus every test it ran and which version won. It uses this to make your next ads better, and you can read all of it in your Journal.</p></details>
            <details><summary>Can you guarantee sales?</summary><p>No one honestly can. What Thrive promises is that it works on your ads every day, sends people to where you sell, and tells you plainly what worked and what didn't.</p></details>
            <details><summary>How much does Thrive cost?</summary><p>One plan: $49 a month, after a 30-day free trial. Your ad budget is separate: you choose it, and you pay it directly to Meta.</p></details>
            <details><summary>Who pays for the ads?</summary><p>You do, directly to Meta, on your own account. Thrive never holds your ad money.</p></details>
            <details><summary>What can Thrive see and change in my Facebook account?</summary><p>Only your ads. Thrive asks Facebook for permission to manage your ads, nothing more, and you can remove it anytime in your Facebook settings.</p></details>
            <details><summary>Where do the ads run?</summary><p>On Facebook and Instagram for now.</p></details>
            <details><summary>What if it isn't working?</summary><p>Your morning note will say so, and what Thrive is trying next. You can pause everything at any time.</p></details>
          </div>
        </section>
      
        <div className="end">
          <h2 className="serif">You run the business. Thrive brings the customers.</h2>
          <p>Free for 30 days, then $49 a month. No contract.</p>
          <a className="btn big" href={`${APP_URL}/signup`}>Get my ads running</a>
        </div>
        <footer><div className="fcol"><span className="logo">Thr<i>ı</i>ve</span><span>AI ad agency that tests, measures and learns</span></div><nav aria-label="Company"><a href="/#how">How it works</a><a href="/pricing">Pricing</a><a href="/privacy">Privacy</a><a href="#">Terms</a><a href="/privacy#delete">Data deletion</a><a href="#">Contact</a></nav><span className="fnote">Example businesses and numbers, for illustration.</span></footer>
      </div>
      <StepTabs />
    </>
  );
}
