import { getOctokit } from "@actions/github";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  draftWithTag,
  ensurePreviewDraft,
  nameDraftAfterTag,
  publish,
} from "../src/releases.js";

const repo = { owner: "acme", repo: "app" };
const api = "https://api.github.com/repos/acme/app/releases";

interface Release {
  id: number;
  tag_name: string;
  name: string;
  draft: boolean;
  prerelease: boolean;
  html_url: string;
}

// A fake of GitHub's releases API, holding the releases it was given.
function releasesAPI(releases: Release[]) {
  const updates: Record<string, unknown>[] = [];
  const created: Record<string, unknown>[] = [];
  server.use(
    http.get(api, ({ request }) => {
      const page = Number(new URL(request.url).searchParams.get("page") ?? 1);
      const perPage = 2;
      const body = releases.slice((page - 1) * perPage, page * perPage);
      const headers: Record<string, string> = {};

      if (page * perPage < releases.length) {
        headers.link = `<${api}?per_page=100&page=${page + 1}>; rel="next"`;
      }

      return HttpResponse.json(body, { headers });
    }),
    http.post(api, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      created.push(body);

      return HttpResponse.json({ id: 99, ...body }, { status: 201 });
    }),
    http.patch(`${api}/:id`, async ({ request, params }) => {
      const body = (await request.json()) as Record<string, unknown>;
      updates.push({ id: Number(params.id), ...body });

      return HttpResponse.json({
        id: Number(params.id),
        html_url: `https://github.com/acme/app/releases/${params.id}`,
      });
    })
  );

  return { updates, created };
}

const release = (
  id: number,
  tag: string,
  draft: boolean,
  name = tag
): Release => ({
  id,
  tag_name: tag,
  name,
  draft,
  prerelease: false,
  html_url: `https://github.com/acme/app/releases/${id}`,
});

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));

afterEach(() => server.resetHandlers());

afterAll(() => server.close());

// @actions/github fetches through undici for proxies, which msw does not see.
const octokit = getOctokit("token", {
  request: { fetch: (...args: Parameters<typeof fetch>) => fetch(...args) },
});

describe("draftWithTag", () => {
  it("finds a draft past the first page", async () => {
    releasesAPI([
      release(1, "v1.0.0", false),
      release(2, "v1.1.0", false),
      release(3, "v1.2.0", true),
    ]);
    expect((await draftWithTag(octokit, repo, "v1.2.0")).id).toBe(3);
  });

  it("rejects a published release, which immutable releases lock", async () => {
    releasesAPI([release(1, "v1.0.0", false)]);
    await expect(draftWithTag(octokit, repo, "v1.0.0")).rejects.toThrow(
      /already published/
    );
  });

  it("rejects a second draft of the same tag", async () => {
    releasesAPI([release(1, "v1.0.0", true), release(2, "v1.0.0", true)]);
    await expect(draftWithTag(octokit, repo, "v1.0.0")).rejects.toThrow(
      /2 releases/
    );
  });

  it("reports a missing release", async () => {
    releasesAPI([]);
    await expect(draftWithTag(octokit, repo, "v1.0.0")).rejects.toThrow(
      /No release/
    );
  });
});

describe("ensurePreviewDraft", () => {
  it("creates a draft prerelease at the commit", async () => {
    const { created } = releasesAPI([]);
    await ensurePreviewDraft(octokit, repo, "v0.1.1-nightly.20261127.4", "abc");
    expect(created).toEqual([
      expect.objectContaining({
        tag_name: "v0.1.1-nightly.20261127.4",
        target_commitish: "abc",
        draft: true,
        prerelease: true,
        make_latest: "false",
      }),
    ]);
  });

  it("keeps the draft of an earlier attempt", async () => {
    const { created } = releasesAPI([
      release(5, "v0.1.1-nightly.20261127.4", true),
    ]);

    await ensurePreviewDraft(octokit, repo, "v0.1.1-nightly.20261127.4", "abc");
    expect(created).toEqual([]);
  });

  it("refuses a preview an earlier attempt published", async () => {
    releasesAPI([release(5, "v0.1.1-nightly.20261127.4", false)]);
    await expect(
      ensurePreviewDraft(octokit, repo, "v0.1.1-nightly.20261127.4", "abc")
    ).rejects.toThrow(/already published/);
  });
});

describe("nameDraftAfterTag", () => {
  it("renames a draft GoReleaser would not find", async () => {
    const { updates } = releasesAPI([release(7, "v1.0.0", true, "app v1.0.0")]);
    await nameDraftAfterTag(octokit, repo, "v1.0.0");
    expect(updates).toEqual([{ id: 7, name: "v1.0.0" }]);
  });

  it("leaves a draft already named after its tag", async () => {
    const { updates } = releasesAPI([release(7, "v1.0.0", true)]);
    await nameDraftAfterTag(octokit, repo, "v1.0.0");
    expect(updates).toEqual([]);
  });
});

describe("publish", () => {
  it("publishes a release", async () => {
    const { updates } = releasesAPI([release(7, "v1.0.0", true)]);
    expect(await publish(octokit, repo, "v1.0.0", false)).toBe(
      "https://github.com/acme/app/releases/7"
    );
    expect(updates).toEqual([{ id: 7, draft: false }]);
  });

  it("publishes a preview as a prerelease that is never latest", async () => {
    const { updates } = releasesAPI([
      release(8, "v1.0.1-nightly.20261127.9", true),
    ]);

    await publish(octokit, repo, "v1.0.1-nightly.20261127.9", true);
    expect(updates).toEqual([
      { id: 8, draft: false, prerelease: true, make_latest: "false" },
    ]);
  });
});
