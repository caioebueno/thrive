// The browser calls the API through this app's own /api path (see next.config.ts),
// so the session cookie stays first-party.
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export async function api<T = unknown>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "include",
    });
  } catch {
    throw new ApiError(0, "network", "We couldn’t reach Thrive. Check your connection and try again.");
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const code = typeof data?.error === "string" ? data.error : "error";
    const message = typeof data?.message === "string" ? data.message : "Something went wrong on our side. Try again in a moment.";
    throw new ApiError(res.status, code, message);
  }
  return (await res.json().catch(() => ({}))) as T;
}

export function sendMagicLink(email: string, intent: "login" | "signup") {
  return api<{ ok: true }>("/auth/magic-link", { email, intent });
}
