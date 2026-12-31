/**
 * What a planning run may do with a proposal that already exists.
 *
 * Purchase and transfer plans are rebuilt after every upload, so a rebuild must
 * never undo a decision somebody made: approving 100 units and then uploading a
 * new stock file must not re-propose the same item, discard an edited quantity,
 * or bring back something already rejected.
 */

export interface ExistingProposal {
  workflowStatus: string;
  lifecycleStatus: string;
  assignedToUserId: string | null;
  recommendedQty: number | null;
  /**
   * True once the order or transfer created from this proposal is counted as
   * inbound stock. From then on the engine's own arithmetic accounts for it, so
   * anything still short is a genuinely new need.
   */
  countedAsInbound: boolean;
}

/**
 * - `KEEP`: leave the existing proposal exactly as it is, propose nothing new.
 * - `REPLACE`: untouched by anyone, so the fresh figures supersede it.
 * - `IGNORE`: finished with, and irrelevant to the new proposal.
 */
export type ProposalDisposition = "KEEP" | "REPLACE" | "IGNORE";

const DECIDED_LIFECYCLES = new Set(["APPROVED", "IN_PROGRESS"]);
const TOUCHED_LIFECYCLES = new Set(["UNDER_REVIEW", "EDITED"]);

/** Somebody approved it, or an order/transfer was drafted from it. */
export function isDecidedProposal(p: {
  workflowStatus: string;
  lifecycleStatus: string;
}): boolean {
  if (["REJECTED", "COMPLETED", "EXPIRED"].includes(p.lifecycleStatus)) return false;
  if (p.workflowStatus === "REJECTED") return false;
  return (
    DECIDED_LIFECYCLES.has(p.lifecycleStatus) ||
    p.workflowStatus === "APPROVED" ||
    p.workflowStatus === "DRAFT_CREATED"
  );
}

export function classifyExistingProposal(
  existing: ExistingProposal,
  nextQty: number | null,
): ProposalDisposition {
  if (existing.workflowStatus === "REJECTED" || existing.lifecycleStatus === "REJECTED") {
    // The same suggestion was already turned down. A different quantity is new
    // evidence and is worth raising again.
    return nextQty !== null && nextQty === existing.recommendedQty ? "KEEP" : "IGNORE";
  }
  if (existing.lifecycleStatus === "COMPLETED" || existing.lifecycleStatus === "EXPIRED") {
    return "IGNORE";
  }
  if (isDecidedProposal(existing)) {
    return existing.countedAsInbound ? "IGNORE" : "KEEP";
  }
  if (
    existing.workflowStatus === "IN_REVIEW" ||
    TOUCHED_LIFECYCLES.has(existing.lifecycleStatus) ||
    existing.assignedToUserId !== null
  ) {
    return "KEEP";
  }
  return "REPLACE";
}
