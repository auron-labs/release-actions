import { getOctokit } from "@actions/github";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { commitCasks } from "../src/homebrew.js";

const repo = { owner: "acme", repo: "app" };
const releases = "https://api.github.com/repos/acme/app/releases";
const casks = "https://api.github.com/repos/acme/homebrew-tap/contents/Casks";
const cask = 'cask "app" do\n  version "1.0.0"\nend\n';
const base64 = (text: string) => Buffer.from(text).toString("base64");

// A fake of a published release and of the tap's contents API.
function github({
  prerelease = false,
  assets = ["app-1.0.0-arm64.dmg", "app.rb"],
  contentType = "application/octet-stream",
  inTap,
}: {
  prerelease?: boolean;
  assets?: string[];
  contentType?: string;
  inTap?: string;
} = {}) {
  const commits: Record<string, unknown>[] = [];
  server.use(
    http.get(`${releases}/tags/v1.0.0`, () =>
      HttpResponse.json({
        prerelease,
        assets: assets.map((name, id) => ({ id, name })),
      })
    ),
    http.get(
      `${releases}/assets/${assets.indexOf("app.rb")}`,
      () => new HttpResponse(cask, { headers: { "content-type": contentType } })
    ),
    http.get(`${casks}/app.rb`, () =>
      inTap === undefined
        ? HttpResponse.json({ message: "Not Found" }, { status: 404 })
        : HttpResponse.json({
            type: "file",
            sha: "old-sha",
            content: base64(inTap),
          })
    ),
    http.put(`${casks}/app.rb`, async ({ request }) => {
      commits.push((await request.json()) as Record<string, unknown>);

      return HttpResponse.json({});
    })
  );

  return commits;
}

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));

afterEach(() => server.resetHandlers());

afterAll(() => server.close());

const octokit = getOctokit("token", {
  request: { fetch: (...args: Parameters<typeof fetch>) => fetch(...args) },
});

const commit = (tap = "acme/homebrew-tap") =>
  commitCasks(octokit, octokit, repo, tap, "v1.0.0");

describe("commitCasks", () => {
  it.each(["application/octet-stream", "text/plain; charset=utf-8"])(
    "adds a new cask served as %s",
    async (contentType) => {
      const commits = github({ contentType });
      await commit();
      expect(commits).toEqual([
        { message: "app: v1.0.0", content: base64(cask) },
      ]);
    }
  );

  it("replaces the cask of an earlier release", async () => {
    const commits = github({ inTap: 'cask "app" do\nend\n' });
    await commit();
    expect(commits).toEqual([
      { message: "app: v1.0.0", content: base64(cask), sha: "old-sha" },
    ]);
  });

  it("commits nothing when the tap is up to date", async () => {
    const commits = github({ inTap: cask });
    await commit();
    expect(commits).toEqual([]);
  });

  it("leaves the tap alone for a prerelease", async () => {
    const commits = github({ prerelease: true });
    await commit();
    expect(commits).toEqual([]);
  });

  it("commits nothing for a release without a cask", async () => {
    const commits = github({ assets: ["app-1.0.0-arm64.dmg"] });
    await commit();
    expect(commits).toEqual([]);
  });

  it("names the tap and cask when the tap rejects the commit", async () => {
    github();
    server.use(
      http.put(`${casks}/app.rb`, () =>
        HttpResponse.json({ message: "Forbidden" }, { status: 403 })
      )
    );
    await expect(commit()).rejects.toThrow(
      /Casks\/app\.rb to acme\/homebrew-tap failed: Forbidden/u
    );
  });

  it("rejects a tap that is not owner/repository", async () => {
    await expect(commit("homebrew-tap")).rejects.toThrow(/owner\/repository/u);
  });
});
