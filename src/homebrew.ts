import * as core from "@actions/core";
import type { getOctokit } from "@actions/github";

type Octokit = ReturnType<typeof getOctokit>;

interface Repo {
  owner: string;
  repo: string;
}

const isNotFound = (error: unknown): boolean =>
  error instanceof Error && "status" in error && error.status === 404;

async function fileInTap(
  octokit: Octokit,
  tap: Repo,
  path: string
): Promise<{ sha: string; content: Buffer } | undefined> {
  try {
    const { data } = await octokit.rest.repos.getContent({ ...tap, path });

    if (Array.isArray(data) || data.type !== "file") {
      throw new Error(`${path} is not a file.`);
    }

    return { sha: data.sha, content: Buffer.from(data.content, "base64") };
  } catch (error) {
    if (isNotFound(error)) {
      return undefined;
    }

    throw error;
  }
}

// Commits the Homebrew casks of a published release to the tap, from where
// they install the release's disk images.
export async function commitCasks(
  octokit: Octokit,
  tapOctokit: Octokit,
  repo: Repo,
  tapName: string,
  tag: string
): Promise<void> {
  const [owner, name, ...rest] = tapName.split("/");

  if (!owner || !name || rest.length > 0) {
    throw new Error(`homebrew-tap must be owner/repository, not "${tapName}"`);
  }

  const tap = { owner, repo: name };
  const { data: release } = await octokit.rest.repos.getReleaseByTag({
    ...repo,
    tag,
  });

  if (release.prerelease) {
    core.info(`${tag} is a prerelease; leaving ${tapName} as it is.`);

    return;
  }

  const casks = release.assets.filter((asset) => asset.name.endsWith(".rb"));

  if (casks.length === 0) {
    core.warning(
      `${tag} has no Homebrew cask. Set macos.homebrew in mygo.json to build one.`
    );

    return;
  }

  for (const cask of casks) {
    const { data } = await octokit.rest.repos.getReleaseAsset({
      ...repo,
      asset_id: cask.id,
      headers: { accept: "application/octet-stream" },
    });

    // SAFETY: Octokit types the asset's metadata, but this media type returns
    // its bytes, as text or a buffer depending on the asset's content type.
    const body = new Response(data as unknown as string | ArrayBuffer);
    const content = Buffer.from(await body.arrayBuffer());
    const path = `Casks/${cask.name}`;

    try {
      const existing = await fileInTap(tapOctokit, tap, path);

      if (existing?.content.equals(content)) {
        core.info(`${tapName} already has the ${path} of ${tag}.`);

        continue;
      }

      await tapOctokit.rest.repos.createOrUpdateFileContents({
        ...tap,
        path,
        message: `${cask.name.slice(0, -".rb".length)}: ${tag}`,
        content: content.toString("base64"),
        sha: existing?.sha,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);

      throw new Error(`Committing ${path} to ${tapName} failed: ${reason}`, {
        cause: error,
      });
    }

    core.notice(`Committed ${path} to ${tapName}.`);
  }
}
