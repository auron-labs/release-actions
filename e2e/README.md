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
3. Install the GitHub App on the repository and add its `APP_ID` and `APP_PRIVATE_KEY` secrets, so release-please opens its release pull request as the app and CI runs on it.

For `mygo-app`, also:

4. Generate the update signing keys with `go tool mygo keygen`, put the contents of `mygo-update.pub` in `updates.publicKey` in `mygo.json`, and commit it.
5. Add the private key as a secret: `gh secret set MYGO_UPDATER_PRIVATE_KEY < mygo-update.key`.

## What to check after a run

- A preview: a published prerelease tagged `v0.1.1-nightly.<date>.<run>`, not marked latest, with every platform's files. For `mygo-app` the files carry the preview version, and `version.go` was rewritten to it.
- A release: push a `feat:` commit, merge the release pull request, and check that release-please's draft was published with the files, and is the latest release.
- No drafts left behind.

To test unreleased changes to the workflow, point a project's `uses:` at a branch of this repository. Its steps still run the action of the last release (see the workflow's header), so changes to `src/` need a release, or a prerelease tag, before these projects run them.
