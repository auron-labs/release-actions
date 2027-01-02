import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

interface WorkflowStep {
  id?: string;
  name?: string;
  if?: string;
  shell?: string;
  run?: string;
  uses?: string;
  env?: Record<string, string>;
  with?: { token?: string };
}

interface WorkflowJob {
  if?: string;
  "runs-on"?: string;
  env?: Record<string, string>;
  steps?: WorkflowStep[];
}

interface Workflow {
  on: {
    workflow_call: {
      inputs: Record<string, { type?: string; default?: unknown }>;
      secrets: Record<string, { required?: boolean }>;
      outputs: Record<string, { value?: string }>;
    };
  };
  jobs: Record<string, WorkflowJob>;
}

const workflow: Workflow = parse(
  readFileSync(
    new URL("../.github/workflows/release.yml", import.meta.url),
    "utf-8"
  )
);

const call = workflow.on.workflow_call;
const releasePlease = workflow.jobs["release-please"];
const releasePleaseSteps = releasePlease?.steps ?? [];

const validationStep = releasePleaseSteps.find(
  (step) => step.name === "Validate release-please authentication"
);

const validationScript = validationStep?.run ?? "";

const stepWithId = (id: string) =>
  releasePleaseSteps.find((step) => step.id === id);

const runValidation = (flags: {
  pat: boolean;
  anyApp: boolean;
  app: boolean;
}) =>
  spawnSync("bash", ["-c", validationScript], {
    encoding: "utf-8",
    env: {
      HAS_PAT: String(flags.pat),
      HAS_ANY_APP: String(flags.anyApp),
      HAS_APP: String(flags.app),
    },
  });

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

describe("release-please authentication", () => {
  it("accepts app credentials or a PAT as optional secrets", () => {
    expect(call.secrets.APP_ID).toEqual({ required: false });
    expect(call.secrets.APP_PRIVATE_KEY).toEqual({ required: false });
    expect(call.secrets.RELEASE_PLEASE_PAT).toEqual({ required: false });
  });

  it("exposes only boolean credential presence flags in the job environment", () => {
    expect(releasePlease?.env).toEqual({
      HAS_PAT: `\${{ secrets.RELEASE_PLEASE_PAT != '' }}`,
      HAS_ANY_APP: `\${{ secrets.APP_ID != '' || secrets.APP_PRIVATE_KEY != '' }}`,
      HAS_APP: `\${{ secrets.APP_ID != '' && secrets.APP_PRIVATE_KEY != '' }}`,
    });
  });

  it("validates the authentication combination before creating an app token", () => {
    const validationIndex = releasePleaseSteps.findIndex(
      (step) => step.name === "Validate release-please authentication"
    );

    const appTokenIndex = releasePleaseSteps.findIndex(
      (step) => step.id === "app-token"
    );

    expect(validationIndex).toBeGreaterThanOrEqual(0);
    expect(appTokenIndex).toBeGreaterThanOrEqual(0);
    expect(validationIndex).toBeLessThan(appTokenIndex);
  });

  it("creates an app token only for a complete app credential pair", () => {
    expect(stepWithId("app-token")?.if).toBe("env.HAS_APP == 'true'");
  });

  it("prefers the app token, then the PAT, then GITHUB_TOKEN", () => {
    expect(stepWithId("release")?.with?.token).toBe(
      `\${{ steps.app-token.outputs.token || secrets.RELEASE_PLEASE_PAT || github.token }}`
    );
  });

  it("validates with boolean environment flags rather than secret interpolation", () => {
    expect(validationStep?.shell).toBe("bash");
    expect(validationScript).not.toContain("${{");
    expect(validationScript).not.toContain("secrets.");

    const variables = [
      ...validationScript.matchAll(/\$(?<variable>[A-Z][A-Z0-9_]*)/gu),
    ]
      .flatMap((match) =>
        match.groups?.variable ? [match.groups.variable] : []
      )
      .toSorted();

    expect([...new Set(variables)]).toEqual([
      "HAS_ANY_APP",
      "HAS_APP",
      "HAS_PAT",
    ]);
  });

  it("accepts at most one complete elevated authentication mode", () => {
    const cases = [
      {
        name: "no elevated credentials, preserving the GITHUB_TOKEN fallback",
        flags: { pat: false, anyApp: false, app: false },
        status: 0,
      },
      {
        name: "a PAT alone",
        flags: { pat: true, anyApp: false, app: false },
        status: 0,
      },
      {
        name: "a complete app credential pair",
        flags: { pat: false, anyApp: true, app: true },
        status: 0,
      },
      {
        name: "a PAT with a complete app credential pair",
        flags: { pat: true, anyApp: true, app: true },
        status: 1,
      },
      {
        name: "a PAT with one app credential",
        flags: { pat: true, anyApp: true, app: false },
        status: 1,
      },
      {
        name: "one app credential alone",
        flags: { pat: false, anyApp: true, app: false },
        status: 1,
      },
    ];

    for (const { name, flags, status } of cases) {
      const result = runValidation(flags);

      expect(result.error).toBeUndefined();
      expect(result.status, name).toBe(status);
    }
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

describe("apt packages", () => {
  const steps = workflow.jobs.goreleaser?.steps ?? [];

  const installIndex = steps.findIndex(
    (step) => step.name === "Install apt packages"
  );

  const installStep = steps[installIndex];

  // A stub sudo prints each argument of each call instead of running it.
  const runInstall = (packages: string) =>
    spawnSync(
      "bash",
      [
        "-eo",
        "pipefail",
        "-c",
        `sudo() { printf '[%s]' "$@"; echo; }\n${installStep?.run ?? ""}`,
      ],
      { encoding: "utf-8", env: { APT_PACKAGES: packages } }
    );

  it("accepts an optional string input that defaults to no packages", () => {
    expect(call.inputs["apt-packages"]).toEqual(
      expect.objectContaining({ type: "string", default: "" })
    );
  });

  it("installs only when packages are given, before GoReleaser runs", () => {
    const goreleaserIndex = steps.findIndex((step) =>
      step.uses?.startsWith("goreleaser/goreleaser-action@")
    );

    expect(installStep?.if).toBe("inputs.apt-packages != ''");
    expect(installIndex).toBeGreaterThanOrEqual(0);
    expect(installIndex).toBeLessThan(goreleaserIndex);
  });

  it("passes the input through the environment, not into the script", () => {
    expect(installStep?.shell).toBe("bash");
    expect(installStep?.env).toEqual({
      APT_PACKAGES: `\${{ inputs.apt-packages }}`,
    });
    expect(installStep?.run).not.toContain("${{");
  });

  it("passes space- or newline-separated packages as separate arguments", () => {
    for (const packages of ["gcc-a g++-b", "gcc-a\ng++-b\n"]) {
      const result = runInstall(packages);

      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toBe(
        "[apt-get][update]\n[apt-get][install][-y][--][gcc-a][g++-b]\n"
      );
    }
  });

  it("does not expand globs in package names", () => {
    expect(runInstall("*").stdout).toContain("[--][*]\n");
  });
});
