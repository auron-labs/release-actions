import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

interface Workflow {
  on: {
    workflow_call: {
      inputs: Record<string, { type?: string; default?: unknown }>;
      outputs: Record<string, { value?: string }>;
    };
  };
  jobs: Record<string, { if?: string; "runs-on"?: string }>;
}

const workflow: Workflow = parse(
  readFileSync(
    new URL("../.github/workflows/release.yml", import.meta.url),
    "utf-8"
  )
);

const call = workflow.on.workflow_call;

describe("release workflow contract", () => {
  it("accepts a boolean publish input that defaults to publishing", () => {
    expect(call.inputs.publish).toEqual(
      expect.objectContaining({ type: "boolean", default: true })
    );
  });

  it("exposes every plan output", () => {
    expect(Object.keys(call.outputs).toSorted()).toEqual([
      "preview",
      "ref",
      "tag",
      "version",
    ]);

    for (const name of ["tag", "ref", "version", "preview"]) {
      expect(call.outputs[name]?.value).toBe(
        `\${{ jobs.plan.outputs.${name} }}`
      );
    }
  });

  it("uses the boolean publish input in the publish job condition", () => {
    expect(workflow.jobs.publish?.if).toBe(
      "always() && inputs.publish && needs.plan.result == 'success' && needs.plan.outputs.tag != '' && !contains(needs.*.result, 'failure') && !contains(needs.*.result, 'cancelled')"
    );
  });
});

describe("runner selection", () => {
  it("lets callers choose the runner of every non-matrix job", () => {
    expect(call.inputs["runs-on"]).toEqual(
      expect.objectContaining({ type: "string", default: "ubuntu-latest" })
    );

    const runners = Object.entries(workflow.jobs).map(([name, job]) => [
      name,
      job["runs-on"],
    ]);

    expect(runners.filter(([, r]) => r === "ubuntu-latest")).toEqual([]);
  });
});
