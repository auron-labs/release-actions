import { describe, expect, it } from "vitest";

import {
  ConfigError,
  checkGoreleaserConfig,
  checkMygoConfig,
  checkReleasePleaseConfig,
  manifestVersion,
  mygoTagPrefix,
  parsePackager,
} from "../src/config.js";

describe("checkReleasePleaseConfig", () => {
  it("accepts drafts with tags, set on the package or at the top", () => {
    checkReleasePleaseConfig(
      JSON.stringify({
        packages: { ".": { draft: true, "force-tag-creation": true } },
      })
    );
    checkReleasePleaseConfig(
      JSON.stringify({
        draft: true,
        "force-tag-creation": true,
        packages: { ".": {} },
      })
    );
  });

  it("rejects releases that are not tagged drafts", () => {
    expect(() =>
      checkReleasePleaseConfig(
        JSON.stringify({ packages: { ".": { draft: true } } })
      )
    ).toThrow(ConfigError);
    expect(() =>
      checkReleasePleaseConfig(
        JSON.stringify({
          draft: true,
          "force-tag-creation": true,
          packages: { ".": { draft: false } },
        })
      )
    ).toThrow(/"draft": true/);
  });

  it("requires a root package", () => {
    expect(() =>
      checkReleasePleaseConfig(JSON.stringify({ packages: { "cli/": {} } }))
    ).toThrow(/"\."/);
  });

  it("names the file when the JSON is invalid", () => {
    expect(() => checkReleasePleaseConfig("{")).toThrow(
      expect.objectContaining({ file: "release-please-config.json" })
    );
  });
});

describe("manifestVersion", () => {
  it("reads the root version", () => {
    expect(manifestVersion('{ ".": "1.2.3" }')).toBe("1.2.3");
    expect(() => manifestVersion("{}")).toThrow(ConfigError);
  });
});

describe("mygo.json", () => {
  const repo = "acme/app";

  it("accepts a versioned app that updates from this repository", () => {
    checkMygoConfig({ version: "1.0.0", updates: { github: repo } }, repo);
  });

  it("rejects another update destination", () => {
    expect(() =>
      checkMygoConfig(
        { version: "1.0.0", updates: { github: "acme/other" } },
        repo
      )
    ).toThrow(/acme\/app/);
    expect(() =>
      checkMygoConfig(
        { version: "1.0.0", updates: { github: repo, s3: {} } },
        repo
      )
    ).toThrow(/s3/);
  });

  it("requires a version for release-please to update", () => {
    expect(() => checkMygoConfig({ updates: { github: repo } }, repo)).toThrow(
      /version/
    );
  });

  it("uses the tag prefix, v by default", () => {
    expect(mygoTagPrefix({})).toBe("v");
    expect(mygoTagPrefix({ updates: { tagPrefix: "desktop-v" } })).toBe(
      "desktop-v"
    );
  });
});

describe("checkGoreleaserConfig", () => {
  it("requires uploads to the existing draft", () => {
    checkGoreleaserConfig(
      ".goreleaser.yaml",
      "release:\n  draft: true\n  use_existing_draft: true\n"
    );
    expect(() =>
      checkGoreleaserConfig(".goreleaser.yaml", "release:\n  draft: true\n")
    ).toThrow(/use_existing_draft/);
    expect(() =>
      checkGoreleaserConfig(".goreleaser.yaml", "version: 2\n")
    ).toThrow(ConfigError);
  });
});

describe("parsePackager", () => {
  it("accepts only supported packagers", () => {
    expect(parsePackager("mygo")).toBe("mygo");
    expect(() => parsePackager("cargo")).toThrow(/mygo or goreleaser/);
  });
});
