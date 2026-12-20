// The marketing site, where the legal pages live.
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://thriveowners.com").replace(/\/$/, "");
export const PRIVACY_URL = `${SITE_URL}/privacy`;
export const TERMS_URL = `${SITE_URL}/terms`;
