import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// Fetches pages for the business lookup. URLs come from owners and from the web, so this refuses
// anything that points inside our own network, and caps time and size.

export interface FetchedPage {
  url: string;
  status: number;
  html: string;
}

export type PageFetcher = (url: string) => Promise<FetchedPage>;

export class BlockedUrlError extends Error {}

const MAX_BYTES = 1_000_000;
const MAX_REDIRECTS = 4;

function privateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return privateAddress(v.slice(7));
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
  }
  const [a = 0, b = 0] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  );
}

async function assertPublic(u: URL): Promise<void> {
  if (!/^https?:$/.test(u.protocol)) throw new BlockedUrlError(`protocol ${u.protocol}`);
  if (u.username || u.password) throw new BlockedUrlError("credentials in URL");
  if (u.port && u.port !== "80" && u.port !== "443") throw new BlockedUrlError(`port ${u.port}`);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) {
    throw new BlockedUrlError(`host ${host}`);
  }
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => privateAddress(a.address))) throw new BlockedUrlError(`private address for ${host}`);
}

export function safeFetcher(opts: { timeoutMs?: number; fetch?: typeof fetch } = {}): PageFetcher {
  const doFetch = opts.fetch ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 8000;
  return async (start) => {
    const signal = AbortSignal.timeout(timeoutMs);
    let url = new URL(start);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertPublic(url);
      const res = await doFetch(url, {
        redirect: "manual",
        signal,
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; ThriveBot/1.0; +https://thrive-web-alpha.vercel.app)",
          accept: "text/html,application/xhtml+xml",
        },
      });
      const next = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && next) {
        url = new URL(next, url);
        continue;
      }
      const type = res.headers.get("content-type") ?? "";
      const html = type.includes("html") || type === "" ? await readCapped(res) : "";
      return { url: url.toString(), status: res.status, html };
    }
    throw new BlockedUrlError("too many redirects");
  };
}

async function readCapped(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => undefined);
  return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, MAX_BYTES));
}
