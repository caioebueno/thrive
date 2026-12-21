import type { Metadata } from "next";
import { APP_URL } from "@/lib/links";
import "./privacy.css";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "What Thrive collects to run your ads, why, who helps us, and how to delete your data.",
};

export default function Privacy() {
  return (
    <>
      <header className="bar">
        <a className="logo" href="/" aria-label="Thrive home">Thr<i>ı</i>ve</a>
        <nav className="nav" aria-label="Sections"><a href="/#how">How it works</a><a href="/#compare">Compare</a><a href="/pricing">Pricing</a><a href="/pricing#faq">Questions</a></nav>
        <div className="right"><a href={`${APP_URL}/login`}>Log in</a><a className="btn" href={`${APP_URL}/signup`}>Start free trial</a></div>
      </header>
      <main className="wrap pv" id="top">
  <div className="ph">
    <p className="kicker">Privacy policy</p>
    <h1 className="serif">Your data, in plain words.</h1>
    <p className="sub">What Thrive collects to run your ads, why, who helps us, and how to take it all back.</p>
    <p className="upd">Last updated December 20, 2026. Applies to the Thrive website and app.</p>
  </div>

  <div className="short">
    <div>
      <h2 className="serif">The short version</h2>
      <p>If you only read one part, read this.</p>
    </div>
    <ul className="sl">
      <li><span className="chk"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg></span><div>We use your data to run your ads<span>Nothing else. We don't sell it or use it for anyone else's ads.</span></div></li>
      <li><span className="chk"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg></span><div>Your ad money never touches us<span>Your budget goes straight to Meta on your own ad account.</span></div></li>
      <li><span className="chk"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg></span><div>Big changes wait for your yes<span>New ads and budget moves aren't made until you tap to approve.</span></div></li>
      <li><span className="chk"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg></span><div>You can leave with everything<span>Disconnect Meta or delete your account anytime. Your ads stay yours.</span></div></li>
    </ul>
  </div>

  <div className="legal cols">
    <nav className="tabs" aria-label="On this page"><a href="#collect" className="on">What we collect</a><a href="#use">How we use it</a><a href="#share">Who we share it with</a><a href="#never">What we never do</a><a href="#meta">Your Meta account</a><a href="#cookies">Cookies and the Meta Pixel</a><a href="#keep">How long we keep it</a><a href="#rights">Your choices</a><a href="#delete">Delete your data</a><a href="#security">Security</a><a href="#kids">Children</a><a href="#changes">Changes</a><a href="#contact">Contact us</a></nav>
    <div className="doc">
      <section id="intro">
        <p>Thrive is run by Bueno Partners LLC, 16475 Happy Eagle Dr, Clermont, FL 34714 ("Thrive", "we", "us"). We make, test and run Facebook and Instagram ads for businesses. This policy covers the people who sign up for Thrive, the people on their team, and visitors to this website.</p>
      </section>

      <section id="collect">
        <h2 className="serif">What we collect</h2>
        <p>We only collect what we need to make, run and report on your ads. It comes from four places.</p>
        <div className="kinds">
          <div className="kind"><span className="tag">From you</span><h3>Your account</h3><p>Your name, email, business name and the details you type in during setup, like your weekly ad budget, where customers buy from you, and the answers you give us about your business.</p></div>
          <div className="kind"><span className="tag">From Meta, with your OK</span><h3>Your Facebook and Instagram</h3><p>When you connect Meta, we get access to your Facebook Page, Instagram account and ad account, and the ad results Meta reports: spend, reach, clicks and messages.</p></div>
          <div className="kind"><span className="tag">From public sources</span><h3>Your business online</h3><p>Public information about your business, such as your website, your public Instagram and Facebook posts, and your Google listing, hours and reviews. We use it to write ads and find where customers can buy from you or get in touch.</p></div>
          <div className="kind"><span className="tag">Automatically</span><h3>How you use Thrive</h3><p>Basic device and usage data, like your browser, pages opened and when you approve a suggestion, so we can keep Thrive working and fix problems. Our website and app also use cookies, including the Meta Pixel (see <a href="#cookies">Cookies and the Meta Pixel</a>).</p></div>
        </div>
        <p>We don't collect data about your customers from your own systems. Ad results from Meta are totals, not a list of who saw your ads.</p>
        <p>Payments are handled by Stripe. We never see or store your full card number.</p>
      </section>

      <section id="use">
        <h2 className="serif">How we use it</h2>
        <ul>
          <li>To make your ads: writing the words, choosing photos from your own posts, and picking who sees them.</li>
          <li>To run and improve them every day, within the budget you set.</li>
          <li>To send your morning note and weekly results by email.</li>
          <li>To ask for your yes before new ads or budget changes.</li>
          <li>To answer you when you contact us, and to keep Thrive secure and working.</li>
        </ul>
        <p>Thrive uses AI (Claude, made by Anthropic) to read public information about your business and to draft ads and notes. We send it only what each task needs, and our agreement with Anthropic doesn't let it train its models on your data.</p>
      </section>

      <section id="share">
        <h2 className="serif">Who we share it with</h2>
        <p>We share data only with the companies that help us run Thrive, and only for that.</p>
        <div className="who2">
          <div className="wr"><b>Meta</b><span>To publish and run your ads on Facebook and Instagram, on your own ad account. Also, through the Meta Pixel, to measure Thrive&apos;s own ads.</span></div>
          <div className="wr"><b>Anthropic</b><span>Our AI provider (Claude). Reads public business information and drafts ads and notes.</span></div>
          <div className="wr"><b>ScrapeCreators</b><span>Fetches public Instagram, Facebook and Google information about your business.</span></div>
          <div className="wr"><b>Resend</b><span>Sends our emails, like your morning note and sign-in links.</span></div>
          <div className="wr"><b>Stripe</b><span>Handles subscription payments. Your card details go to Stripe, not to us.</span></div>
          <div className="wr"><b>Railway and Vercel</b><span>Host the Thrive website, app and database.</span></div>
        </div>
        <p>We may also share data if the law requires it, or with a buyer if Thrive is ever sold, in which case this policy still applies to your data.</p>
      </section>

      <section id="never">
        <h2 className="serif">What we never do</h2>
        <div className="never">
          <p><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg><span>Sell your data, or rent it to anyone.</span></p>
          <p><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg><span>Use your data or results to run ads for another business.</span></p>
          <p><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg><span>Hold or spend your ad money. It goes straight to Meta.</span></p>
          <p><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg><span>Post to your Page or Instagram as you, outside the ads you approved.</span></p>
        </div>
      </section>

      <section id="meta">
        <h2 className="serif">Your Meta account</h2>
        <p>Thrive connects to Meta with Facebook Login. You choose which Page, Instagram account and ad account to share, and Meta shows you each permission before you agree. We keep the access Meta gives us encrypted.</p>
        <p>You can remove Thrive's access anytime in Thrive's settings, or in Facebook under Settings, Business integrations. Your ads, Page and ad account stay yours. We use data from Meta only as Meta's Platform Terms allow.</p>
      </section>

      <section id="cookies">
        <h2 className="serif">Cookies and the Meta Pixel</h2>
        <p>Our website (thriveowners.com) and the Thrive app use the Meta Pixel, a small piece of code from Meta. It sets cookies in your browser and sends Meta information about your visit, such as the pages you open, your browser and device, your IP address, and when you create a Thrive account.</p>
        <p>We use this to measure and improve the ads we run for Thrive itself, for example to count how many people signed up after seeing one. Meta may also use this information to deliver and improve ads, as its own <a href="https://www.facebook.com/privacy/policy/">Privacy Policy</a> describes. This is about Thrive&apos;s own ads, not the ads we run for your business.</p>
        <p>Our website may also record visits with Thrive&apos;s own tool, so we can see how people use the site and fix what confuses them. It notes the pages you open, where you click and scroll, and a replay of what the page showed. It hides what you type into forms, never stores your IP address, and keeps the visit in Thrive&apos;s own systems, not with an ad network.</p>
        <p>You can block or delete cookies in your browser settings, and choose how Meta uses this kind of information under <a href="https://www.facebook.com/adpreferences/ad_settings">Ad settings</a> in your Facebook or Instagram account. Thrive works without these cookies.</p>
      </section>

      <section id="keep">
        <h2 className="serif">How long we keep it</h2>
        <p>We keep your data while your account is open. If you delete your account, we delete your personal data and disconnect Meta within 30 days, except what we must keep by law, such as billing records. Backups clear within 90 days after that.</p>
      </section>

      <section id="rights">
        <h2 className="serif">Your choices</h2>
        <p>Wherever you live, you can ask us to:</p>
        <ul>
          <li>Show you the data we have about you, or send you a copy.</li>
          <li>Fix anything that's wrong.</li>
          <li>Delete your data.</li>
          <li>Stop emails you don't want. Every email has an unsubscribe link.</li>
        </ul>
        <p>Depending on where you live, such as California or the EU, the law may give you more rights, including to complain to a data protection authority. We'll answer every request within 30 days and won't treat you differently for asking.</p>
      </section>

      <section id="delete">
        <h2 className="serif">Delete your data</h2>
        <p>You can delete your Thrive account and data yourself:</p>
        <ul className="steps">
          <li><span>In Thrive, open Settings, then Account.</span></li>
          <li><span>Choose Delete account and confirm.</span></li>
          <li><span>We disconnect Meta and delete your data within 30 days. Your ads and ad account stay in your own Facebook account.</span></li>
        </ul>
        <p>Can't sign in, or removed Thrive from Facebook? Email <a href="mailto:privacy@thriveowners.com">privacy@thriveowners.com</a> from the address on your account and we'll do it for you. Removing Thrive in Facebook's Business integrations also sends us a request to delete the data we got from Meta.</p>
      </section>

      <section id="security">
        <h2 className="serif">Security</h2>
        <p>Data is encrypted when it travels and when it's stored, access inside Thrive is limited to the people who need it, and your Meta access is stored encrypted. No system is perfectly safe, so if something goes wrong that affects you, we'll tell you.</p>
      </section>

      <section id="kids">
        <h2 className="serif">Children</h2>
        <p>Thrive is for businesses. It isn't meant for anyone under 18, and we don't knowingly collect children's data.</p>
      </section>

      <section id="changes">
        <h2 className="serif">Changes</h2>
        <p>If we change this policy, we'll update the date at the top. For changes that matter, we'll email you before they apply.</p>
      </section>

      <section id="contact" style={{ paddingBottom: "0" }}>
        <h2 className="serif">Contact us</h2>
        <div className="contact"><p>Questions about your data? Email <a href="mailto:privacy@thriveowners.com">privacy@thriveowners.com</a>.<br />We answer within two business days.</p><a className="btn" href="mailto:privacy@thriveowners.com">Email us</a></div>
      </section>
    </div>
  </div>

  <div className="end">
    <h2 className="serif">Try it free for 30 days</h2>
    <p>Set your weekly budget. Thrive does the rest.</p>
    <a className="btn big" href={`${APP_URL}/signup`}>Start free trial</a>
  </div>
  <footer><div className="fcol"><span className="logo">Thr<i>ı</i>ve</span><span>AI ad agency that tests, measures and learns</span></div><nav aria-label="Company"><a href="/#how">How it works</a><a href="/pricing">Pricing</a><a href="/privacy" aria-current="page" style={{ color: "var(--ink)" }}>Privacy</a><a href="#">Terms</a><a href="#delete">Data deletion</a><a href="#">Contact</a></nav><span className="fnote">Questions about your data? privacy@thriveowners.com</span></footer>
</main>
    </>
  );
}
