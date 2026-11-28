const semver = /^(\d+)\.(\d+)\.(\d+)$/;
const marker = "x-release-please-version";

// The same version pattern release-please's generic updater replaces.
const versionOnLine = /\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?/;

// A preview of the release after `current`: the next patch with a nightly
// prerelease suffix, so it sorts after `current` and before any release that
// follows it.
export function previewVersion(
  current: string,
  date: Date,
  runNumber: number
): string {
  const m = semver.exec(current);

  if (!m) {
    throw new Error(
      `.release-please-manifest.json has version "${current}"; expected MAJOR.MINOR.PATCH`
    );
  }

  const day = date.toISOString().slice(0, 10).replaceAll("-", "");

  return `${m[1]}.${m[2]}.${Number(m[3]) + 1}-nightly.${day}.${runNumber}`;
}

// Replaces the version on every line marked x-release-please-version, and
// returns undefined when no line is marked.
export function setMarkedVersion(
  text: string,
  version: string
): string | undefined {
  let found = false;

  const lines = text.split("\n").map((line) => {
    if (!line.includes(marker) || !versionOnLine.test(line)) {
      return line;
    }

    found = true;

    return line.replace(versionOnLine, version);
  });

  return found ? lines.join("\n") : undefined;
}

// MyGo refuses to package a version without its own CHANGELOG.md section.
export function addChangelogSection(
  changelog: string | undefined,
  version: string,
  sha: string
): string {
  return `## ${version}\n\nPreview build of ${sha}.\n\n${changelog ?? ""}`;
}
