import { parse } from "yaml";

export type Packager = "mygo" | "goreleaser";

// A problem in a project file, reported as an annotation on that file.
export class ConfigError extends Error {
  constructor(
    readonly file: string,
    message: string
  ) {
    super(message);
  }
}

export function parsePackager(value: string): Packager {
  if (value === "mygo" || value === "goreleaser") {
    return value;
  }

  throw new Error(`packager must be mygo or goreleaser, not "${value}"`);
}

interface ReleasePleaseConfig {
  draft?: boolean;
  "force-tag-creation"?: boolean;
  packages?: Record<
    string,
    { draft?: boolean; "force-tag-creation"?: boolean }
  >;
}

export function checkReleasePleaseConfig(text: string): void {
  const file = "release-please-config.json";
  const config = parseJSON<ReleasePleaseConfig>(file, text);
  const root = config.packages?.["."];

  if (!root) {
    throw new ConfigError(
      file,
      'Configure the package at "." under "packages"; only a root package is supported.'
    );
  }

  if (
    (root.draft ?? config.draft) !== true ||
    (root["force-tag-creation"] ?? config["force-tag-creation"]) !== true
  ) {
    throw new ConfigError(
      file,
      'Set "draft": true and "force-tag-creation": true. Immutable releases accept assets only while they are drafts, and drafts need their tag created.'
    );
  }
}

export function manifestVersion(text: string): string {
  const file = ".release-please-manifest.json";
  const version = parseJSON<Record<string, unknown>>(file, text)["."];

  if (typeof version !== "string") {
    throw new ConfigError(file, 'Set the version of the "." package.');
  }

  return version;
}

interface MygoConfig {
  version?: unknown;
  updates?: { github?: unknown; s3?: unknown; tagPrefix?: unknown };
}

export function parseMygoConfig(text: string): MygoConfig {
  return parseJSON<MygoConfig>("mygo.json", text);
}

export function mygoTagPrefix(config: MygoConfig): string {
  return typeof config.updates?.tagPrefix === "string"
    ? config.updates.tagPrefix
    : "v";
}

export function checkMygoConfig(config: MygoConfig, repository: string): void {
  const file = "mygo.json";

  if (typeof config.version !== "string") {
    throw new ConfigError(
      file,
      'Set "version", and have release-please update it through extra-files with "jsonpath": "$.version".'
    );
  }

  if (config.updates?.s3 !== undefined) {
    throw new ConfigError(
      file,
      "updates.s3 is not supported; releases publish to GitHub."
    );
  }

  if (config.updates?.github !== repository) {
    throw new ConfigError(
      file,
      `Set updates.github to "${repository}", the repository this workflow releases.`
    );
  }
}

export function checkGoreleaserConfig(file: string, text: string): void {
  let config: {
    release?: { draft?: unknown; use_existing_draft?: unknown };
  } | null;

  try {
    config = parse(text);
  } catch (error) {
    throw new ConfigError(file, `Invalid YAML: ${(error as Error).message}`);
  }

  if (
    config?.release?.draft !== true ||
    config.release.use_existing_draft !== true
  ) {
    throw new ConfigError(
      file,
      "Set release.draft and release.use_existing_draft to true, so GoReleaser uploads to the draft this workflow publishes."
    );
  }
}

function parseJSON<T>(file: string, text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw new ConfigError(file, `Invalid JSON: ${(error as Error).message}`);
  }
}
