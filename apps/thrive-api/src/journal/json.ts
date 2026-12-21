import type { JournalActionRecord, JournalEntryRecord } from "./store.js";

/** An action as the owner's journal gets it. */
export function actionJson(a: JournalActionRecord) {
  return {
    id: a.id,
    kind: a.kind,
    urgent: a.urgent,
    title: a.title,
    reason: a.reason,
    approve_label: a.approveLabel,
    skip_label: a.skipLabel,
    preview: a.preview ?? null,
    status: a.status,
    decided_at: a.decidedAt?.toISOString() ?? null,
  };
}

/** An entry as the owner's journal gets it. */
export function entryJson(e: JournalEntryRecord) {
  return {
    id: e.id,
    date: e.date,
    kind: e.kind,
    title: e.title,
    summary: e.summary,
    for_you: e.actions.map(actionJson),
    blocks: e.blocks,
    published_at: e.publishedAt?.toISOString() ?? null,
  };
}

/** An entry as the team dashboard gets it: the owner's view plus review details and what each action changes. */
export function teamEntryJson(e: JournalEntryRecord) {
  return {
    ...entryJson(e),
    for_you: e.actions.map((a) => ({ ...actionJson(a), change: a.change })),
    status: e.status,
    plan_run_id: e.planRunId,
    reviewed_by: e.reviewedBy,
    reviewed_at: e.reviewedAt?.toISOString() ?? null,
    hold_note: e.holdNote,
    created_at: e.createdAt.toISOString(),
  };
}
