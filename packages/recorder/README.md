# @thriveowners/recorder

Records visits to a customer's site into a Thrive **data store**: page views, clicks, rage clicks, scroll depth,
form sends, errors, custom events and conversions, plus an [rrweb](https://github.com/rrweb-io/rrweb) screen
recording. The Thrive team makes the data store in the team app (Data stores → New data store) and gets its key.

## React / Next.js

```tsx
// app/layout.tsx
import { ThriveRecorder } from "@thriveowners/recorder/react";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <ThriveRecorder storeId="ds_8f2k1m9q4x7w3b5n">{children}</ThriveRecorder>
      </body>
    </html>
  );
}
```

Conversions and other custom events:

```tsx
import { TrackClick, useThrive } from "@thriveowners/recorder/react";

const { track } = useThrive();
track("order_click", { item: "tacos" }, { conversion: true });

<TrackClick name="call_tap" conversion>
  <a href="tel:+15555550123">Call us</a>
</TrackClick>
```

Props (all optional except `storeId`):

| Prop | Default | |
| --- | --- | --- |
| `storeId` | | The data store's key, `ds_` and 16 characters. |
| `enabled` | `true` | Set to `false` until the visitor accepts cookies; turning it off stops the recorder. |
| `recordScreen` | `true` | `false` keeps events only, no screen recording. |
| `maskAllText` | `false` | Replace all page text in the recording with `*`. |
| `respectDoNotTrack` | `true` | Skip visitors who send Do Not Track or Global Privacy Control. |
| `endpoint` | production thrive-api (`https://thrive-api-prod.up.railway.app`) | Point at staging (`https://thrive-api-production-9d3b8036.up.railway.app`) or local thrive-api. |
| `flushIntervalMs` | `5000` | How often batches are sent. |
| `debug` | `false` | Log to the console. |

## Without React

```ts
import { createRecorder } from "@thriveowners/recorder";
const recorder = createRecorder({ storeId: "ds_8f2k1m9q4x7w3b5n" });
recorder.track("signup", {}, { conversion: true });
```

## Privacy

- Every `<input>`, `<textarea>` and `<select>` is masked in the recording. Click text is never read from form fields.
- `data-thrive-mask` on an element masks its text; `data-thrive-block` leaves it out of the recording entirely.
- Visitors get a random id in `localStorage` (`thrive_visitor`); a visit lives in `sessionStorage` and ends after 30
  minutes without activity. No names, emails or IP addresses are stored. The country comes from the edge's geo header.
- The site using this must say so in its privacy policy.

## How it sends

Batches go to `POST {endpoint}/v1/collect/{storeId}` as JSON with `content-type: text/plain` (no CORS preflight; works
with `sendBeacon` when the page is hidden). The server answers `{ "record": false }` when the visit wasn't sampled or
reached its 25 MB cap, and 403 when the store is paused or the site isn't on its domain list; the recorder then stops.
The wire format is `src/types.ts`, checked by `CollectBody` in `apps/thrive-api/src/lib/sites.ts`.
