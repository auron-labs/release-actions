# release-actions

A reusable GitHub Actions workflow that releases Go projects with [release-please](https://github.com/googleapis/release-please), packaged by [MyGo](https://github.com/egoist/mygo) for desktop apps or [GoReleaser](https://goreleaser.com) for CLIs, with optional preview prereleases of every push.

It works with GitHub [immutable releases](https://docs.github.com/en/code-security/supply-chain-security/understanding-your-software-supply-chain/immutable-releases): every build uploads to a draft release, which is published once they all succeed.

## What it does

On each push to the default branch:

1. release-please updates its release pull request, or creates a draft release and tag when that pull request has been merged.
2. If it created a release, the packager builds it and uploads to the draft.
3. Otherwise, with `nightly: true`, the workflow creates a draft prerelease tagged `v<next patch>-nightly.<yyyymmdd>.<run>`, such as `v0.4.1-nightly.20261127.42`, and builds that. The version sorts after the current release and before the next one, and is never marked latest, so installed apps and install scripts stay on stable releases.
4. Once every build succeeds, it publishes the draft, unless `publish` is `false`.
5. With `homebrew-tap`, it commits the Homebrew cask of a published MyGo release to your tap.

Runs queue rather than cancel each other. A failed run leaves its draft behind; re-run the failed jobs to finish it.

## Use it

```yaml
# .github/workflows/release.yml
name: release

on:
  push:
    branches: [main]

jobs:
  release:
    uses: auron-labs/release-actions/.github/workflows/release.yml@v1
    permissions:
      contents: write
      issues: write
      pull-requests: write
    with:
      packager: mygo # or goreleaser
      nightly: true
    secrets: inherit
```

`secrets: inherit` works only for repositories in the same organization. Elsewhere, pass the secrets you need by name.

### Inputs

| Input | Default | Purpose |
| --- | --- | --- |
| `packager` | required | `mygo` or `goreleaser`. |
| `nightly` | `false` | Publish a preview prerelease of pushes that create no release. |
| `publish` | `true` | Publish the release after the builds. Set to `false` to add files to the draft from later jobs and publish it yourself. |
| `runs-on` | `ubuntu-latest` | Runner label for every job except the MyGo matrix; set each matrix row's `os` in `mygo-matrix`. |
| `setup` | `go` | `go` sets up Go from `go.mod`; `mise` runs `jdx/mise-action` with the project's `mise.toml`. |
| `version-files` |  | Newline-separated files whose `x-release-please-version` lines get the preview version, such as a Go version constant. `mygo.json` is handled for MyGo. |
| `sentry-dsn-var` |  | Go variable that MyGo builds link to the `SENTRY_DSN` secret, such as `example.com/app/internal/errreport.dsn`. GoReleaser builds read `SENTRY_DSN` from the environment instead. |
| `mygo-matrix` | macOS, Windows and Linux, arm64 and amd64 | JSON list of `{name, os, platform}` build rows. |
| `mygo-before-build` |  | Command run once before MyGo builds. When set, `mygo.json`'s `buildCommand` is skipped. |
| `mygo-before-platform` |  | Command run for each target with `GOOS`, `GOARCH` and `GOEXE` set, for resources that must match the target. |
| `goreleaser-version` | `~> v2` | GoReleaser version. |
| `homebrew-tap` |  | Tap repository, as `owner/homebrew-tap`, for the [Homebrew cask](#homebrew-casks-for-mygo-apps) of MyGo releases. |

### Outputs

The workflow exposes the build plan to later jobs in the caller workflow:

| Output | Meaning |
| --- | --- |
| `tag` | The release tag being built, or empty when there is nothing to build. |
| `ref` | The ref to check out: the tag for a stable release, or the commit SHA for a preview. Empty when there is nothing to build. |
| `version` | The preview version. Empty for a stable release and when there is nothing to build. |
| `preview` | `true` for a preview, `false` for a stable release, and empty when there is nothing to build. |

### Secrets

| Secret | Used by |
| --- | --- |
| `MYGO_UPDATER_PRIVATE_KEY` | MyGo, to sign update files. It must match `updates.publicKey` in `mygo.json`. |
| `SENTRY_DSN` | MyGo through `sentry-dsn-var`; GoReleaser through the environment. |
| `HOMEBREW_TAP_GITHUB_TOKEN` | A token that can write the tap's contents: GoReleaser, when it publishes a Homebrew formula, and MyGo with `homebrew-tap`. |
| `APP_ID`, `APP_PRIVATE_KEY` | release-please, to act as a GitHub App with contents, issues and pull requests write access. |
| `RELEASE_PLEASE_PAT` | release-please, as an alternative to app credentials. |

#### release-please authentication

Use either a GitHub App or a personal access token for release-please, or neither. A GitHub App is preferred because its installation tokens are short-lived and narrowly scoped. Passing `RELEASE_PLEASE_PAT` with either app secret, or passing only one of `APP_ID` and `APP_PRIVATE_KEY`, fails before release-please runs.

With neither credential, release-please uses `GITHUB_TOKEN`. That still manages releases, but pull requests opened with `GITHUB_TOKEN` do not trigger workflows, so CI does not run on the release pull request.

A PAT is user-bound and usually longer-lived, so use a fine-grained PAT limited to the release repository, with contents, issues and pull requests read/write access. It also needs workflows read/write access if release-please updates files under `.github/workflows`. Store it as `RELEASE_PLEASE_PAT`, or map an existing secret:

```yaml
secrets:
  RELEASE_PLEASE_PAT: ${{ secrets.PAT }}
```

When organization secrets include both authentication modes, do not use `secrets: inherit`; pass only the secrets for the mode you want.

## Homebrew casks for MyGo apps

MyGo builds a [cask](https://docs.brew.sh/Cask-Cookbook) of a macOS app and uploads it with the disk images. This workflow commits it to `Casks/` in your tap once the release is published. Previews and other prereleases leave the tap as it is.

1. Use MyGo from `github.com/auron-labs/mygo` 0.15.0 or later.
2. Set `macos.homebrew` in `mygo.json`, and keep `dmg` in `macos.formats`.
3. Pass `homebrew-tap`, and the `HOMEBREW_TAP_GITHUB_TOKEN` secret.

```yaml
with:
  packager: mygo
  homebrew-tap: acme/homebrew-tap
secrets:
  HOMEBREW_TAP_GITHUB_TOKEN: ${{ secrets.HOMEBREW_TAP_GITHUB_TOKEN }}
```

Build both macOS architectures in one `mygo-matrix` row, as the default does, or the cask covers only one of them. The `homebrew.yml` workflow that MyGo generates is not needed: publishing with `GITHUB_TOKEN` does not trigger it.

## Adding files to the release

The packagers upload to a draft because immutable releases cannot change after publication. To add files they do not build, set `publish: false`, upload the files from jobs that depend on the release, then publish the draft. With `publish: false` the caller owns final publication: if the final publish job does not run, the release remains an unpublished draft.

```yaml
jobs:
  release:
    uses: auron-labs/release-actions/.github/workflows/release.yml@v1
    permissions:
      contents: write
      issues: write
      pull-requests: write
    with:
      packager: mygo
      publish: false
    secrets: inherit

  extension:
    needs: release
    if: needs.release.outputs.tag != ''
    runs-on: ubuntu-latest
    permissions:
      contents: write
    steps:
      - uses: actions/checkout@v7
        with:
          ref: ${{ needs.release.outputs.ref }}
          persist-credentials: false
      - run: ./build-extension
      - name: Upload extension archives
        env:
          GH_TOKEN: ${{ github.token }}
          TAG: ${{ needs.release.outputs.tag }}
        run: gh release upload "$TAG" dist/*.zip

  publish:
    needs: [release, extension]
    if: needs.release.outputs.tag != ''
    runs-on: ubuntu-latest
    permissions:
      contents: write
    steps:
      - uses: auron-labs/release-actions@v1
        with:
          command: publish
          tag: ${{ needs.release.outputs.tag }}
          preview: ${{ needs.release.outputs.preview }}
```

The workflow commits a Homebrew cask only when it publishes the release itself. With `publish: false`, add a job that does so after yours:

```yaml
homebrew:
  needs: [release, publish]
  if: needs.release.outputs.preview == 'false'
  runs-on: ubuntu-latest
  permissions:
    contents: read
  steps:
    - uses: auron-labs/release-actions@v1
      with:
        command: homebrew
        tag: ${{ needs.release.outputs.tag }}
        homebrew-tap: acme/homebrew-tap
        tap-token: ${{ secrets.HOMEBREW_TAP_GITHUB_TOKEN }}
```

## Project requirements

All projects:

- `release-please-config.json` with one package at `.`, `"draft": true` and `"force-tag-creation": true`, and `.release-please-manifest.json`. The workflow fails early without the draft settings.
- Conventional commits on the default branch.

MyGo projects:

- `mygo.json` with `version`, and `updates.github` set to the repository. Have release-please update the version through `extra-files`: `{ "type": "json", "path": "mygo.json", "jsonpath": "$.version" }`.
- The MyGo CLI pinned as a tool in `go.mod`, so `go tool mygo` runs it.

GoReleaser projects:

- `.goreleaser.yaml` with `release.draft: true` and `release.use_existing_draft: true`. The workflow fails early without them. `release.mode: keep-existing` keeps release-please's notes.
- `skip_upload: auto` on Homebrew, Scoop and similar publishers, so previews don't reach them.

## Example: a MyGo app with a bundled CLI

```yaml
with:
  packager: mygo
  nightly: true
  setup: mise
  version-files: internal/buildinfo/buildinfo.go
  sentry-dsn-var: example.com/app/internal/errreport.dsn
  mygo-before-build: mise run build:web
  mygo-before-platform: >-
    go build -ldflags "-X example.com/app/internal/errreport.dsn=$SENTRY_DSN" -o "resources/$GOOS-$GOARCH/app-cli$GOEXE" ./cmd/app-cli
```

## Versioning

Releases of this repository are tagged `vX.Y.Z`, and the major tag (such as `v1`) moves to each new release. Pin the major tag, or a full commit SHA for strict pinning.

The workflow's steps run this repository's action at the workflow's own release, so a pinned workflow never runs newer step code. Every other action it uses is pinned to a commit SHA.

## Security

Report vulnerabilities privately; see [SECURITY.md](SECURITY.md).

## Development

The workflow's steps are a TypeScript action (`action.yml`, `src/`) that checks the project's configuration, plans the build, sets preview versions, publishes drafts and commits Homebrew casks. The action runs on Node.js 24; development uses [Bun](https://bun.sh):

```sh
bun install
bun run test       # unit tests, with GitHub's API faked over HTTP
bun run typecheck
bun run build       # bundles dist/index.js, which the action runs; commit it
```

CI fails when `dist/` does not match the source, and lints the workflows with actionlint and [zizmor](https://docs.zizmor.sh).

`e2e/` holds a MyGo app and a GoReleaser CLI that release through the workflow from repositories of their own; see [e2e/README.md](e2e/README.md).

Commits follow [conventional commits](https://www.conventionalcommits.org); release-please releases this repository.
