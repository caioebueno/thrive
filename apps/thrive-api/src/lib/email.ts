import { Resend } from "resend";

export interface SignInEmail {
  to: string;
  link: string;
  kind: "signup" | "login" | "team";
}

export interface SetupReadyEmail {
  to: string;
  businessName: string;
  /** Where the button goes: the app home. */
  link: string;
}

export interface Mailer {
  sendSignInLink(email: SignInEmail): Promise<void>;
  sendSetupReady(email: SetupReadyEmail): Promise<void>;
}

const COPY = {
  signup: { subject: "Finish creating your Thrive account", lead: "Use this link to finish creating your account." },
  login: { subject: "Your Thrive sign-in link", lead: "Use this link to sign in to Thrive." },
  team: { subject: "Your Thrive team sign-in link", lead: "Use this link to sign in to Thrive’s team area." },
};

export function signInEmailContent({ link, kind }: SignInEmail): { subject: string; html: string; text: string } {
  const c = COPY[kind];
  const note = "It works once and expires in 15 minutes. If you didn't ask for it, you can ignore this email.";
  const text = `${c.lead}\n\n${link}\n\n${note}\n\nThrive`;
  const html = `<!doctype html><html><body style="margin:0;background:#ffffff;font-family:Inter,system-ui,-apple-system,sans-serif;color:#1c1c1c">
<div style="max-width:480px;margin:0 auto;padding:40px 24px">
<p style="font-family:Georgia,serif;font-size:24px;line-height:32px;margin:0 0 24px">Thrive</p>
<p style="font-size:16px;line-height:24px;margin:0 0 24px">${c.lead}</p>
<p style="margin:0 0 24px"><a href="${link}" style="display:inline-block;background:#2f7d4f;color:#ffffff;text-decoration:none;font-weight:500;font-size:16px;line-height:44px;padding:0 24px;border-radius:22px">${kind === "signup" ? "Finish creating my account" : kind === "team" ? "Sign in to the team area" : "Sign in to Thrive"}</a></p>
<p style="font-size:14px;line-height:20px;color:#6b6b6b;margin:0">${note}</p>
</div></body></html>`;
  return { subject: c.subject, html, text };
}

function escapeHtml(v: string): string {
  return v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** Sent when setup finishes. Promises nothing about results or timing. */
export function setupReadyEmailContent({ businessName, link }: SetupReadyEmail): { subject: string; html: string; text: string } {
  const subject = "Your first day on Thrive is ready";
  const lead = `We’ve set up Thrive for ${businessName}. Open it to see your first day.`;
  const note = "You’re getting this because you set up Thrive with this email.";
  const text = `${lead}\n\n${link}\n\n${note}\n\nThrive`;
  const html = `<!doctype html><html><body style="margin:0;background:#ffffff;font-family:Inter,system-ui,-apple-system,sans-serif;color:#1c1c1c">
<div style="max-width:480px;margin:0 auto;padding:40px 24px">
<p style="font-family:Georgia,serif;font-size:24px;line-height:32px;margin:0 0 24px">Thrive</p>
<p style="font-size:16px;line-height:24px;margin:0 0 24px">${escapeHtml(lead)}</p>
<p style="margin:0 0 24px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#2f7d4f;color:#ffffff;text-decoration:none;font-weight:500;font-size:16px;line-height:44px;padding:0 24px;border-radius:22px">Open Thrive</a></p>
<p style="font-size:14px;line-height:20px;color:#6b6b6b;margin:0">${note}</p>
</div></body></html>`;
  return { subject, html, text };
}

export function resendMailer(apiKey: string, from: string): Mailer {
  const resend = new Resend(apiKey);
  return {
    async sendSignInLink(email) {
      const { subject, html, text } = signInEmailContent(email);
      const { error } = await resend.emails.send({ from, to: email.to, subject, html, text });
      if (error) throw new Error(`Resend: ${error.name}: ${error.message}`);
    },
    async sendSetupReady(email) {
      const { subject, html, text } = setupReadyEmailContent(email);
      const { error } = await resend.emails.send({ from, to: email.to, subject, html, text });
      if (error) throw new Error(`Resend: ${error.name}: ${error.message}`);
    },
  };
}
