import { describe, expect, it } from "vitest";

import {
  addChangelogSection,
  previewVersion,
  setMarkedVersion,
} from "../src/version.js";

describe("previewVersion", () => {
  it("is a nightly prerelease of the next patch", () => {
    expect(previewVersion("0.4.0", new Date("2026-11-27T23:59:00Z"), 42)).toBe(
      "0.4.1-nightly.20261127.42"
    );
  });

  it("rejects a manifest version that is not MAJOR.MINOR.PATCH", () => {
    expect(() => previewVersion("1.2", new Date(), 1)).toThrow(
      /MAJOR.MINOR.PATCH/
    );
    expect(() => previewVersion("1.2.3-beta.1", new Date(), 1)).toThrow(
      /MAJOR.MINOR.PATCH/
    );
  });
});

describe("setMarkedVersion", () => {
  it("replaces the version on marked lines only", () => {
    const text =
      'const Version = "0.1.0" // x-release-please-version\nconst Other = "4.5.6"\n';

    expect(setMarkedVersion(text, "0.1.1-nightly.20261127.42")).toBe(
      'const Version = "0.1.1-nightly.20261127.42" // x-release-please-version\nconst Other = "4.5.6"\n'
    );
  });

  it("replaces an earlier prerelease whole", () => {
    expect(
      setMarkedVersion(
        'version = "1.2.3-beta.1+b7" # x-release-please-version',
        "2.0.0"
      )
    ).toBe('version = "2.0.0" # x-release-please-version');
  });

  it("reports a file with no marked line", () => {
    expect(
      setMarkedVersion('const Version = "0.1.0"\n', "0.2.0")
    ).toBeUndefined();
  });
});

describe("addChangelogSection", () => {
  it("puts the preview section first", () => {
    expect(
      addChangelogSection("# Changelog\n", "0.1.1-nightly.1.1", "abc")
    ).toBe("## 0.1.1-nightly.1.1\n\nPreview build of abc.\n\n# Changelog\n");
  });

  it("creates a changelog when there is none", () => {
    expect(addChangelogSection(undefined, "0.1.1-nightly.1.1", "abc")).toBe(
      "## 0.1.1-nightly.1.1\n\nPreview build of abc.\n\n"
    );
  });
});
