// Calls go to /api/*, which next.config.ts rewrites to thrive-api, so the session cookie is first-party.

export interface ApiErrorBody {
  code: string;
  message: string;
  field?: string;
  retry_after?: number;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiErrorBody };

const NETWORK_ERROR: ApiErrorBody = {
  code: "network",
  message: "We couldn’t reach Thrive. Check your connection and try again.",
};

export async function api<T = unknown>(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: init.method ?? "GET",
      credentials: "include",
      headers: { ...(init.body === undefined ? {} : { "content-type": "application/json" }), ...init.headers },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    return { ok: false, error: NETWORK_ERROR };
  }

  const text = await res.text();
  let json: unknown = undefined;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    // not JSON
  }

  if (res.ok) return { ok: true, data: json as T };

  const err = (json as { error?: ApiErrorBody } | undefined)?.error;
  if (err?.message) return { ok: false, error: err };
  if (res.status === 429) {
    return { ok: false, error: { code: "rate_limited", message: "Too many tries. Wait a minute, then try again." } };
  }
  return { ok: false, error: { code: "unknown", message: "Something went wrong on our side. Try again in a moment." } };
}

/** Light check before sending; the API validates again. Returns a message that says how to fix it. */
export function emailProblem(value: string): string | null {
  const v = value.trim();
  if (!v) return "Enter your email address.";
  if (!v.includes("@")) return "Add an @, like name@business.com.";
  const [local, domain = ""] = v.split("@");
  if (!local) return "Add the part before @, like name@business.com.";
  if (!domain) return "Add the part after @, like name@business.com.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return "Check the part after @, like name@business.com.";
  return null;
}

// The email moves between screens in sessionStorage, never in the URL.
const EMAIL_KEY = "thrive:auth-email";

export function rememberEmail(email: string): void {
  try {
    sessionStorage.setItem(EMAIL_KEY, email);
  } catch {
    // storage blocked; the screens still work, just without prefill
  }
}

export function recallEmail(): string {
  try {
    return sessionStorage.getItem(EMAIL_KEY) ?? "";
  } catch {
    return "";
  }
}
