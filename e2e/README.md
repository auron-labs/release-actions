# End-to-end projects

Two small projects that release through the workflow, one per packager. Each must be its own public repository, because release-please, drafts and immutable releases act on the repository that calls the workflow.

| Directory  | Packager        | Repository it expects                |
| ---------- | --------------- | ------------------------------------ |
| `mygo-app` | MyGo, native UI | `auron-labs/release-actions-e2e-app` |
| `go-cli`   | GoReleaser      | `auron-labs/release-actions-e2e-cli` |

Both run with `nightly: true`, so every push publishes a preview, and merging the release pull request publishes a release.

## Set up a repository

1. Create the repository, and push the directory's contents as its root on `main`.
2. In **Settings → General → Releases**, turn on immutable releases.
3. Choose one release-please authentication mode, so the release pull request triggers CI:
   - Preferred: install the GitHub App on the repository and add its `APP_ID` and `APP_PRIVATE_KEY` secrets.
   - Alternatively, add a fine-grained PAT scoped to the repository as `RELEASE_PLEASE_PAT`, with contents, issues and pull requests write access (and workflows write access if release-please edits workflow files).

   Do not configure both modes; the workflow rejects conflicting credentials. To cover both modes, set up one fixture repository with the app and the other with a PAT.

For `mygo-app`, also:

4. Generate the update signing keys with `go tool mygo keygen`, put the contents of `mygo-update.pub` in `updates.publicKey` in `mygo.json`, and commit it.
5. Add the private key as a secret: `gh secret set MYGO_UPDATER_PRIVATE_KEY < mygo-update.key`.

## What to check after a run

- A preview: a published prerelease tagged `v0.1.1-nightly.<date>.<run>`, not marked latest, with every platform's files. For `mygo-app` the files carry the preview version, and `version.go` was rewritten to it.
- A release: push a `feat:` commit, merge the release pull request, and check that release-please's draft was published with the files, and is the latest release.
- No drafts left behind.

## Check permissions and GHCR

The GoReleaser job inherits the caller's token permissions, which only a run on GitHub can confirm. After changing permissions or the `ghcr` input, run these with each caller's `uses:` on the branch under test:

- `go-cli` as it is, without `packages: write`: the run starts, the GHCR login is skipped, and the release publishes. Leave its workflow without that permission, as it covers existing callers.
- `mygo-app` as it is: the run starts.
- A copy of `go-cli` with `ghcr: true` and `packages: write`, whose `.goreleaser.yaml` has `dockers` for `linux/amd64` and `linux/arm64` and `docker_manifests`: the job's "Set up job" log shows `Packages: write`, and both images and the manifest reach GHCR.

To test unreleased changes to the workflow, point a project's `uses:` at a branch of this repository. Its steps still run the action of the last release (see the workflow's header), so changes to `src/` need a release, or a prerelease tag, before these projects run them.
