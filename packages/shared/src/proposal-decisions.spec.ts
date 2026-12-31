import { describe, expect, it } from "vitest";
import {
  classifyExistingProposal,
  isDecidedProposal,
  type ExistingProposal,
} from "./proposal-decisions.js";

const base: ExistingProposal = {
  workflowStatus: "PROPOSED",
  lifecycleStatus: "NEW",
  assignedToUserId: null,
  recommendedQty: 100,
  countedAsInbound: false,
};

describe("classifyExistingProposal", () => {
  it("replaces a proposal nobody has touched", () => {
    expect(classifyExistingProposal(base, 120)).toBe("REPLACE");
  });

  it("keeps a proposal somebody edited, is reviewing, or was assigned", () => {
    expect(classifyExistingProposal({ ...base, workflowStatus: "IN_REVIEW" }, 120)).toBe("KEEP");
    expect(classifyExistingProposal({ ...base, lifecycleStatus: "EDITED" }, 120)).toBe("KEEP");
    expect(classifyExistingProposal({ ...base, assignedToUserId: "u1" }, 120)).toBe("KEEP");
  });

  it("keeps an approval until its order is counted as inbound", () => {
    const approved = { ...base, workflowStatus: "APPROVED", lifecycleStatus: "APPROVED" };
    const drafted = { ...base, workflowStatus: "DRAFT_CREATED", lifecycleStatus: "IN_PROGRESS" };
    expect(classifyExistingProposal(approved, 120)).toBe("KEEP");
    expect(classifyExistingProposal(drafted, 120)).toBe("KEEP");
    // Confirmed: the engine already nets it off, so a remaining need is new.
    expect(classifyExistingProposal({ ...drafted, countedAsInbound: true }, 20)).toBe("IGNORE");
  });

  it("does not repeat a rejected suggestion unless the quantity changed", () => {
    const rejected = { ...base, workflowStatus: "REJECTED", lifecycleStatus: "REJECTED" };
    expect(classifyExistingProposal(rejected, 100)).toBe("KEEP");
    expect(classifyExistingProposal(rejected, 140)).toBe("IGNORE");
    // An unknown quantity is not the same as an equal one.
    expect(classifyExistingProposal({ ...rejected, recommendedQty: null }, null)).toBe("IGNORE");
  });

  it("ignores finished proposals even though their workflow status lingers", () => {
    const done = { ...base, workflowStatus: "DRAFT_CREATED", lifecycleStatus: "COMPLETED" };
    expect(classifyExistingProposal(done, 50)).toBe("IGNORE");
    expect(isDecidedProposal(done)).toBe(false);
  });
});
