import type { Metadata } from "next";
import { APP_URL } from "@/lib/links";

export const metadata: Metadata = {
  title: "Pricing",
  description: "One plan, $49 a month, after a 30-day free trial. Your ad budget is separate and paid directly to Meta. No contract.",
};

export default function Pricing() {
  return (
    <>
      <header className="bar">
        <a className="logo" href="/" aria-label="Thrive home">Thr<i>ı</i>ve</a>
        <nav className="nav" aria-label="Sections"><a href="/#how">How it works</a><a href="/#compare">Compare</a><a href="/pricing" aria-current="page" style={{ color: "var(--ink)" }}>Pricing</a><a href="#faq">Questions</a></nav>
        <div className="right"><a href={`${APP_URL}/login`}>Log in</a><a className="btn" href={`${APP_URL}/signup`}>Start free trial</a></div>
      </header>
      <main className="wrap" id="top">
        <div className="ph">
          <p className="kicker">Pricing</p>
          <h1 className="serif">One plan. Everything an ad agency does.</h1>
          <p className="sub">Try Thrive free for 30 days. After that, $49 a month. Cancel anytime.</p>
        </div>
      
        <div className="plan">
          <div className="pl">
            <h2 className="serif">Thrive</h2>
            <p>Your AI ad agency for Facebook and Instagram.</p>
            <p className="found">One plan, everything included</p><div className="price"><b>$49</b><span>a month</span></div>
            <p>Plus the ad budget you choose, paid directly to Meta.</p>
            <span className="trial">First 30 days free</span>
            <a className="btn big" href={`${APP_URL}/signup`}>Start free trial</a>
            <p className="fine">No contract. No setup fee. Cancel anytime.</p>
          </div>
          <div className="pr">
            <h3 className="serif">Everything is included</h3>
            <ul className="inc"><li><span className="chk"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg></span><div>Ads made for you<span>Facebook and Instagram ads, written and designed for your business</span></div></li><li><span className="chk"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg></span><div>Improved every day<span>Thrive moves money to what brings people in</span></div></li><li><span className="chk"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg></span><div>Sent where you sell<span>Your website, WhatsApp, phone or Instagram messages</span></div></li><li><span className="chk"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg></span><div>A note every morning<span>What changed, why, and what it brought in</span></div></li><li><span className="chk"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg></span><div>Weekly results<span>Customers and cost per customer, next to before Thrive</span></div></li><li><span className="chk"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg></span><div>Your yes on big changes<span>New ads and budget moves wait for one tap</span></div></li></ul>
          </div>
        </div>
      
        <section style={{ borderTop: "0" }}>
          <div className="split">
            <div>
              <h2 className="serif">Two costs, both clear</h2>
              <p className="lead" style={{ marginBottom: "0" }}>Thrive's fee pays for the work. Your ad budget pays Meta to show the ads. You set the budget, and it goes straight to Meta on your own account, so you always see where every dollar went.</p>
            </div>
            <div className="bill" aria-label="Example month">
              <div className="bl"><span>Thrive<small>Making, running and improving your ads</small></span><b>$49</b></div>
              <div className="bl"><span>Your ad budget<small>Example: $10 a day for 30 days, paid to Meta</small></span><b>$300</b></div>
              <div className="bl" style={{ border: "0", padding: "0" }}><span><strong>Example month</strong></span><b>$349</b></div>
              <p className="ex">Example ad budget. You choose your own and can change it anytime.</p>
            </div>
          </div>
        </section>
      
        <section>
          <h2 className="serif">Agency help, without the agency bill</h2>
          <p className="lead">What you pay each month for someone to run your ads, before the ad budget itself.</p>
          <div className="bars2" aria-label="Monthly management fee comparison">
            <div><span>Typical agency</span><i style={{ width: "100%", background: "#e8e8e2" }}>About $500 to $3,000+</i></div>
            <div><span>Thrive</span><i style={{ width: "10%", minWidth: "fit-content", background: "var(--green)", color: "#fff" }}>$49</i></div>
          </div>
          <p className="ex" style={{ marginTop: "20px" }}>Agency fee range: Fit Small Business, 2026 roundup of Facebook ad management services. Bar lengths start at the low end of the agency range.</p>
        </section>
      
        <section id="faq" className="faq">
          <h2 className="serif">Billing questions</h2>
          <div><details><summary>When am I charged?</summary><p>Nothing for the first 30 days. On day 31 the plan starts, billed monthly at $49 a month.</p></details><details><summary>Can I cancel during the trial?</summary><p>Yes. Cancel before day 31 and you pay Thrive nothing. Any ad budget already spent on Meta stays spent.</p></details><details><summary>Is the ad budget included in the price?</summary><p>No. You choose your weekly ad budget and pay it directly to Meta on your own account. Thrive never holds your ad money.</p></details><details><summary>How much should I spend on ads?</summary><p>You decide. Thrive works with the weekly budget you set and tells you each week what it brought in, so you can raise or lower it.</p></details><details><summary>Is there a contract or setup fee?</summary><p>No contract and no setup fee. Pause or cancel anytime.</p></details><details><summary>What happens to my ads if I cancel?</summary><p>They stay in your own Facebook ad account. Thrive stops running them, and you keep everything.</p></details></div>
        </section>
      
        <div className="end">
          <h2 className="serif">Try it free for 30 days</h2>
          <p>Set your weekly budget. Thrive does the rest.</p>
          <a className="btn big" href={`${APP_URL}/signup`}>Start free trial</a>
        </div>
        <footer><div className="fcol"><span className="logo">Thr<i>ı</i>ve</span><span>AI ad agency that tests, measures and learns</span></div><nav aria-label="Company"><a href="/#how">How it works</a><a href="/pricing">Pricing</a><a href="/privacy">Privacy</a><a href="#">Terms</a><a href="/privacy#delete">Data deletion</a><a href="#">Contact</a></nav><span className="fnote">Example numbers, for illustration.</span></footer>
      </main>
    </>
  );
}
