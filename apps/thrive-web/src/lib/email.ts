// Same rules as the API's EmailBody schema, with messages that say how to fix it.
export function emailError(raw: string): string | null {
  const v = raw.trim();
  if (!v) return "Enter your email.";
  if (!v.includes("@")) return "Add an @, like name@business.com.";
  const [user, domain] = v.split("@");
  if (!user) return "Add the part before @, like name@business.com.";
  if (!domain) return "Add the part after @, like name@business.com.";
  if (!/^[^\s@]+\.[^\s@]{2,}$/.test(domain)) return "Check the part after @, like name@business.com.";
  if (/\s/.test(v)) return "Remove the spaces.";
  return null;
}
