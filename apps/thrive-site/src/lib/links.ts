// Where "Log in" and "Get my ads running" send people: the Thrive web app (apps/thrive-web).
export const APP_URL = (process.env.NEXT_PUBLIC_APP_URL ?? "https://staging.thriveowners.com").replace(/\/$/, "");
