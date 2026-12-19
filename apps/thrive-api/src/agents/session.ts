import { buildProfile } from "../lib/facts.js";
import { companyBrief, loadCompanyData, type CompanyData, type CompanySources } from "./companyData.js";
import type { AdLibrarySource } from "../lib/adLibrary.js";
import { AD_LIBRARY_MAX_SEARCHES, type AgentId, type ToolContext } from "./tools.js";

/**
 * What one ad-plan run needs to give its agents data: the snapshot of one business, its brief, and a tool context
 * per agent. A finding the data collector saves goes to the database and into the snapshot, so the other agents
 * see it on their next lookup.
 */
export interface AgentDataSession {
  data: CompanyData;
  /** The brief at the start of the run. Fixed for the run, so every agent's prompt starts the same and is cached. */
  brief: string;
  contextFor(agent: AgentId): ToolContext;
}

export async function startAgentData(src: CompanySources, userId: string, adLibrary?: AdLibrarySource | null): Promise<AgentDataSession | null> {
  const data = await loadCompanyData(src, userId);
  if (!data) return null;
  const saveFindings: ToolContext["saveFindings"] = async (facts) => {
    await src.gather.saveFacts(data.businessId, "web", {}, facts);
    const at = src.now();
    const keys = new Set(facts.map((f) => f.key));
    data.facts = data.facts.filter((f) => !(f.source === "web" && keys.has(f.key)));
    data.facts.push(
      ...facts.map((f, i) => ({
        ...f,
        id: `web:${at.getTime()}:${i}`,
        sourceUrl: f.sourceUrl ?? null,
        evidence: f.evidence ?? null,
        source: "web" as const,
        lookupId: null,
        metaReadId: null,
        observedAt: at,
        replacedAt: null,
      })),
    );
    data.profile = buildProfile(data.facts);
  };
  const library = adLibrary ? { source: adLibrary, searchesLeft: { n: AD_LIBRARY_MAX_SEARCHES } } : null;
  return {
    data,
    brief: companyBrief(data),
    contextFor: (agent) => ({ agent, data, saveFindings, adLibrary: library }),
  };
}
