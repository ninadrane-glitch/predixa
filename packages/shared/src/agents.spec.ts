import { describe, expect, it } from "vitest";
import {
  AGENT_CATALOG,
  AGENT_KEYS,
  agentWithDependants,
  dueScheduleDate,
  findBlockingDependency,
  summarizeWorkflowStatus,
  type AgentKey,
  type AgentStepState,
} from "./agents.js";

const step = (status: AgentStepState["status"], disabled = false): AgentStepState => ({
  status,
  disabled,
});

describe("agent catalogue", () => {
  it("lists every agent once, after everything it depends on", () => {
    expect(AGENT_CATALOG.map((a) => a.key)).toEqual([...AGENT_KEYS]);
    const seen = new Set<AgentKey>();
    for (const agent of AGENT_CATALOG) {
      for (const dep of agent.dependsOn) expect(seen.has(dep)).toBe(true);
      seen.add(agent.key);
    }
  });
});

describe("findBlockingDependency", () => {
  it("blocks dependants of a failed agent and leaves independent ones alone", () => {
    const steps = new Map<AgentKey, AgentStepState>([
      ["DATA_INTELLIGENCE", step("COMPLETED")],
      ["DEMAND_FORECASTING", step("COMPLETED")],
      ["EXCESS_STOCK", step("FAILED")],
    ]);
    expect(findBlockingDependency("DECISIONS", steps)).toBe("EXCESS_STOCK");
    expect(findBlockingDependency("PROCUREMENT", steps)).toBeNull();
    expect(findBlockingDependency("WAREHOUSE_OPTIMIZATION", steps)).toBeNull();
  });

  it("carries a block through an agent that was itself skipped", () => {
    const steps = new Map<AgentKey, AgentStepState>([
      ["DATA_INTELLIGENCE", step("FAILED")],
      ["DEMAND_FORECASTING", step("SKIPPED")],
    ]);
    expect(findBlockingDependency("PROCUREMENT", steps)).toBe("DEMAND_FORECASTING");
  });

  it("does not block on an agent somebody switched off", () => {
    const steps = new Map<AgentKey, AgentStepState>([
      ["DEMAND_FORECASTING", step("COMPLETED")],
      ["EXCESS_STOCK", step("SKIPPED", true)],
    ]);
    expect(findBlockingDependency("DECISIONS", steps)).toBeNull();
  });
});

describe("agentWithDependants", () => {
  it("includes everything downstream, in order", () => {
    expect(agentWithDependants("DATA_INTELLIGENCE")).toEqual([...AGENT_KEYS]);
    expect(agentWithDependants("EXCESS_STOCK")).toEqual(["EXCESS_STOCK", "DECISIONS"]);
    expect(agentWithDependants("PROCUREMENT")).toEqual(["PROCUREMENT"]);
  });
});

describe("summarizeWorkflowStatus", () => {
  it("separates clean, partial and total failure", () => {
    expect(summarizeWorkflowStatus([step("COMPLETED"), step("SKIPPED", true)])).toBe("COMPLETED");
    expect(summarizeWorkflowStatus([step("COMPLETED"), step("FAILED")])).toBe(
      "COMPLETED_WITH_ERRORS",
    );
    expect(summarizeWorkflowStatus([step("FAILED"), step("SKIPPED")])).toBe("FAILED");
  });
});

describe("dueScheduleDate", () => {
  const timezone = "Asia/Kolkata";
  it("uses the organization's own clock and date", () => {
    // 20:00 UTC on the 30th is 01:30 on the 31st in India.
    const now = new Date("2026-12-30T20:00:00Z");
    expect(dueScheduleDate({ now, timezone, dailyHour: 1 })).toBe("2026-12-31");
    expect(dueScheduleDate({ now, timezone, dailyHour: 6 })).toBeNull();
    expect(dueScheduleDate({ now, timezone: "UTC", dailyHour: 6 })).toBe("2026-12-30");
  });
  it("is never due when switched off, and midnight counts as hour 0", () => {
    const now = new Date("2026-12-30T18:35:00Z"); // 00:05 IST
    expect(dueScheduleDate({ now, timezone, dailyHour: null })).toBeNull();
    expect(dueScheduleDate({ now, timezone, dailyHour: 0 })).toBe("2026-12-31");
  });
});
