import { existsSync, readFileSync, writeFileSync } from "node:fs";

import * as core from "@actions/core";
import { context, getOctokit } from "@actions/github";

import {
  ConfigError,
  checkGoreleaserConfig,
  checkMygoConfig,
  checkReleasePleaseConfig,
  manifestVersion,
  mygoTagPrefix,
  parseMygoConfig,
  parsePackager,
} from "./config.js";
import type { Packager } from "./config.js";
import { commitCasks } from "./homebrew.js";
import {
  draftWithTag,
  ensurePreviewDraft,
  nameDraftAfterTag,
  publish,
} from "./releases.js";
import {
  addChangelogSection,
  previewVersion,
  setMarkedVersion,
} from "./version.js";

const octokit = () => getOctokit(core.getInput("token", { required: true }));

const packager = (): Packager =>
  parsePackager(core.getInput("packager", { required: true }));

function read(file: string): string {
  if (!existsSync(file)) {
    throw new ConfigError(file, `${file} is missing.`);
  }

  return readFileSync(file, "utf-8");
}

// Validates the project's release configuration and, given a tag, that its
// draft release is ready for uploads.
async function check(): Promise<void> {
  const tag = core.getInput("tag");
  checkReleasePleaseConfig(read("release-please-config.json"));
  manifestVersion(read(".release-please-manifest.json"));

  if (packager() === "mygo") {
    const config = parseMygoConfig(read("mygo.json"));
    checkMygoConfig(config, `${context.repo.owner}/${context.repo.repo}`);
    const builds = `${mygoTagPrefix(config)}${config.version}`;

    if (tag && tag !== builds) {
      throw new ConfigError(
        "mygo.json",
        `The release is ${tag}, but mygo.json builds ${builds}.`
      );
    }
  } else {
    const file =
      existsSync(".goreleaser.yml") && !existsSync(".goreleaser.yaml")
        ? ".goreleaser.yml"
        : ".goreleaser.yaml";

    checkGoreleaserConfig(file, read(file));
  }

  if (tag) {
    await draftWithTag(octokit(), context.repo, tag);
  }
}

// Decides what this run builds: the release release-please just created,
// a preview, or nothing.
async function plan(): Promise<void> {
  const released = core.getInput("released") === "true";

  if (released) {
    const tag = core.getInput("release-tag", { required: true });

    if (packager() === "goreleaser") {
      await nameDraftAfterTag(octokit(), context.repo, tag);
    } else {
      await draftWithTag(octokit(), context.repo, tag);
    }

    core.setOutput("tag", tag);
    core.setOutput("ref", tag);
    core.setOutput("preview", "false");

    return;
  }

  if (!core.getBooleanInput("nightly")) {
    core.info("release-please created no release, and previews are off.");

    return;
  }

  const version = previewVersion(
    manifestVersion(read(".release-please-manifest.json")),
    new Date(),
    context.runNumber
  );

  const prefix =
    packager() === "mygo"
      ? mygoTagPrefix(parseMygoConfig(read("mygo.json")))
      : "v";

  const tag = prefix + version;
  await ensurePreviewDraft(octokit(), context.repo, tag, context.sha);
  core.info(`Building the preview ${tag}.`);
  core.setOutput("tag", tag);
  core.setOutput("ref", context.sha);
  core.setOutput("version", version);
  core.setOutput("preview", "true");
}

// Writes a preview version into the checkout.
function setVersion(): void {
  const version = core.getInput("version", { required: true });

  for (const file of core.getMultilineInput("version-files")) {
    const updated = setMarkedVersion(read(file), version);

    if (updated === undefined) {
      throw new ConfigError(
        file,
        "No line is marked x-release-please-version."
      );
    }

    writeFileSync(file, updated);
  }

  if (packager() === "mygo") {
    const config = parseMygoConfig(read("mygo.json"));
    writeFileSync(
      "mygo.json",
      `${JSON.stringify({ ...config, version }, null, 2)}\n`
    );

    const changelog = existsSync("CHANGELOG.md")
      ? readFileSync("CHANGELOG.md", "utf-8")
      : undefined;

    writeFileSync(
      "CHANGELOG.md",
      addChangelogSection(changelog, version, context.sha)
    );
  }
}

async function publishRelease(): Promise<void> {
  const tag = core.getInput("tag", { required: true });

  const url = await publish(
    octokit(),
    context.repo,
    tag,
    core.getBooleanInput("preview")
  );

  core.notice(`Published ${url}`);
}

async function homebrew(): Promise<void> {
  await commitCasks(
    octokit(),
    getOctokit(core.getInput("tap-token", { required: true })),
    context.repo,
    core.getInput("homebrew-tap", { required: true }),
    core.getInput("tag", { required: true })
  );
}

const commands: Record<string, () => void | Promise<void>> = {
  check,
  plan,
  "set-version": setVersion,
  publish: publishRelease,
  homebrew,
};

try {
  const command = core.getInput("command", { required: true });
  const run = commands[command];

  if (!run) {
    throw new Error(
      `command must be one of ${Object.keys(commands).join(", ")}, not "${command}"`
    );
  }

  await run();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);

  if (error instanceof ConfigError) {
    core.error(message, { file: error.file });
  }

  core.setFailed(message);
}
