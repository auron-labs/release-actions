import type { getOctokit } from "@actions/github";

type Octokit = ReturnType<typeof getOctokit>;

interface Repo {
  owner: string;
  repo: string;
}

type Release = Awaited<
  ReturnType<Octokit["rest"]["repos"]["getRelease"]>
>["data"];

// Releases with this tag, drafts included. GitHub's lookup by tag skips
// drafts, and a draft has no git tag yet, so this lists them all.
export async function releasesWithTag(
  octokit: Octokit,
  repo: Repo,
  tag: string
): Promise<Release[]> {
  const found: Release[] = [];

  for await (const page of octokit.paginate.iterator(
    octokit.rest.repos.listReleases,
    { ...repo, per_page: 100 }
  )) {
    found.push(...page.data.filter((r) => r.tag_name === tag));
  }

  return found;
}

export async function draftWithTag(
  octokit: Octokit,
  repo: Repo,
  tag: string
): Promise<Release> {
  const releases = await releasesWithTag(octokit, repo, tag);
  const [release] = releases;

  if (!release) {
    throw new Error(`No release is tagged ${tag}.`);
  }

  if (releases.length > 1) {
    throw new Error(
      `${releases.length} releases are tagged ${tag}; delete the extra drafts and re-run the failed jobs.`
    );
  }

  if (!release.draft) {
    throw new Error(
      `The release ${tag} is already published, and immutable releases cannot take new files.`
    );
  }

  return release;
}

// Creates the draft prerelease of a preview, or keeps the one an earlier
// attempt of the same run created.
export async function ensurePreviewDraft(
  octokit: Octokit,
  repo: Repo,
  tag: string,
  sha: string
): Promise<void> {
  const existing = await releasesWithTag(octokit, repo, tag);

  if (existing.length > 0) {
    await draftWithTag(octokit, repo, tag);

    return;
  }

  await octokit.rest.repos.createRelease({
    ...repo,
    tag_name: tag,
    target_commitish: sha,
    name: tag,
    body: `Preview build of ${sha}.`,
    draft: true,
    prerelease: true,
    make_latest: "false",
  });
}

// GoReleaser's use_existing_draft finds the draft by name, which it
// defaults to the tag.
export async function nameDraftAfterTag(
  octokit: Octokit,
  repo: Repo,
  tag: string
): Promise<void> {
  const draft = await draftWithTag(octokit, repo, tag);

  if (draft.name !== tag) {
    await octokit.rest.repos.updateRelease({
      ...repo,
      release_id: draft.id,
      name: tag,
    });
  }
}

export async function publish(
  octokit: Octokit,
  repo: Repo,
  tag: string,
  preview: boolean
): Promise<string> {
  const draft = await draftWithTag(octokit, repo, tag);

  const { data } = await octokit.rest.repos.updateRelease({
    ...repo,
    release_id: draft.id,
    draft: false,
    ...(preview ? { prerelease: true, make_latest: "false" as const } : {}),
  });

  return data.html_url;
}
