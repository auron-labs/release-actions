# release-actions

A reusable GitHub Actions workflow that releases projects with [release-please](https://github.com/googleapis/release-please). Use [MyGo](https://github.com/egoist/mygo) for Go desktop apps or [GoReleaser](https://goreleaser.com) for Go, Bun, Node.js, and Rust CLIs. The workflow can also publish preview prereleases.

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
| `setup` | `go` | `go` reads `go.mod`. `mise` installs the tools in `mise.toml`. For GoReleaser, `bun` and `node` set up the runtime from `package.json`. |
| `version-files` |  | Newline-separated files whose `x-release-please-version` lines get the preview version, such as a Go version constant. `mygo.json` is handled for MyGo. |
| `sentry-dsn-var` |  | Go variable that MyGo builds link to the `SENTRY_DSN` secret, such as `example.com/app/internal/errreport.dsn`. GoReleaser builds read `SENTRY_DSN` from the environment instead. |
| `mygo-matrix` | macOS, Windows and Linux, arm64 and amd64 | JSON list of `{name, os, platform}` build rows. |
| `mygo-before-build` |  | Command run once before MyGo builds. When set, `mygo.json`'s `buildCommand` is skipped. |
| `mygo-before-platform` |  | Command run for each target with `GOOS`, `GOARCH` and `GOEXE` set, for resources that must match the target. |
| `goreleaser-version` | `~> v2` | GoReleaser version. |
| `apt-packages` |  | Whitespace-separated apt packages installed before GoReleaser runs, such as `gcc-aarch64-linux-gnu g++-aarch64-linux-gnu` for CGO cross compilation. GoReleaser only; needs a Debian or Ubuntu runner. |
| `ghcr` | `false` | GoReleaser only: log in to `ghcr.io` to [push images](#push-images-to-ghcr-with-goreleaser). Requires `packages: write`. |
| `homebrew-tap` |  | Tap repository, as `owner/homebrew-tap`, for the [Homebrew cask](#homebrew-casks-for-mygo-apps) of MyGo releases. |

Release builds cache mise-managed tools, Go modules and build outputs, and the Bun executable. Commit `go.sum`, `bun.lock` (or `bun.lockb`), `package-lock.json` (or `npm-shrinkwrap.json`), and `Cargo.lock` at the repository root as applicable. Go uses `go.mod` and `go.sum` in its cache key. Bun and npm package caches and the Cargo registry archive cache use their respective lockfiles. Cargo caching applies to GoReleaser with `setup: mise`.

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

## Package a CLI for Linux, macOS, and Windows

Set `packager: goreleaser` in the caller workflow. Use `setup` to select the tools installed on the runner. The `builds` section in `.goreleaser.yaml` selects the builder and target platforms. Each example below uses one runner to build for all targets.

Start with the following `.goreleaser.yaml` and append a `builds` section from below. This produces `.tar.gz` archives for Linux and macOS, `.zip` archives for Windows, and a checksum file.

```yaml
version: 2

archives:
  - formats: [tar.gz]
    format_overrides:
      - goos: windows
        formats: [zip]

checksum:
  name_template: checksums.txt

release:
  draft: true
  use_existing_draft: true
  mode: keep-existing
```

For the root release-please package, use `"release-type": "node"` for Bun or Node.js, and `"release-type": "rust"` for Rust. Keep the draft and tag settings from the [Go CLI example](e2e/go-cli/release-please-config.json).

### Bun

Set `setup: bun` and pin Bun in `package.json` with `"packageManager": "bun@1.4.0"`. If your CLI has dependencies, add `bun install --frozen-lockfile` to GoReleaser's top-level `before.hooks`. The Bun builder requires GoReleaser 2.6 or newer.

```yaml
builds:
  - builder: bun
    main: ./src/cli.ts
    targets:
      [
        linux-x64-baseline,
        linux-arm64,
        darwin-x64,
        darwin-arm64,
        windows-x64-baseline,
      ]
```

See the [GoReleaser Bun builder](https://goreleaser.com/customization/builds/builders/bun/) for target names and build options.

### Node.js

Set `setup: node`. The single executable application (SEA) builder requires GoReleaser 2.16 or newer and Node.js 25.5.0 or newer. Pin `engines.node` in `package.json` to the version you want to ship. GoReleaser uses its embedded release index to download that version for each target. For example, GoReleaser 2.20.3 supports Node.js `26.13.1`. If GoReleaser reports `no embedded entry`, update `goreleaser-version` to a release that includes your Node.js version. Configure your build script to emit the SEA entry point under `build/`. GoReleaser uses `dist/` for its own output.

```yaml
before:
  hooks:
    - npm ci
    - npm run build

builds:
  - builder: node
    main: build/cli.cjs
    targets:
      [linux-x64, linux-arm64, darwin-x64, darwin-arm64, win-x64, win-arm64]
```

See the [GoReleaser Node.js builder](https://goreleaser.com/customization/builds/builders/node/) for SEA settings.

### Rust

Set `setup: mise` and `runs-on: macos-latest` so the runner provides the macOS SDK. Install Rust and Zig through `mise.toml`. The example uses `cargo-zigbuild` for Linux and macOS and MinGW-w64 for Windows. GoReleaser requires version 2.5 or newer for Rust and adds the configured Rust targets through `rustup`.

```toml
# mise.toml
[tools]
rust = "1.100.1"
zig = "0.17.1"
```

```yaml
before:
  hooks:
    - cargo install --locked --version 0.23.4 cargo-zigbuild
    - brew install mingw-w64

builds:
  - id: rust-unix
    builder: rust
    binary: my-cli # Match the Cargo binary name.
    targets:
      - x86_64-unknown-linux-gnu
      - aarch64-unknown-linux-gnu
      - x86_64-apple-darwin
      - aarch64-apple-darwin
  - id: rust-windows
    builder: rust
    binary: my-cli
    command: build
    targets: [x86_64-pc-windows-gnu]
    env:
      - CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc
```

See the [GoReleaser Rust builder](https://goreleaser.com/customization/builds/builders/rust/) for Cargo workspace settings. Crates with native dependencies may need target-specific headers and libraries.

With your project's toolchain installed, run `goreleaser release --snapshot --clean` locally to build and inspect the archives without publishing them.

## Push images to GHCR with GoReleaser

With `ghcr: true`, the workflow logs in to `ghcr.io` with `GITHUB_TOKEN` before GoReleaser runs, so GoReleaser can push the images and manifests in `.goreleaser.yaml`. Grant the calling job `packages: write` too:

```yaml
permissions:
  contents: write
  issues: write
  pull-requests: write
  packages: write
with:
  packager: goreleaser
  ghcr: true
```

Callers that don't use `ghcr` need no change.

- The GoReleaser job, including your project's build hooks, runs with every permission the calling job grants. Grant only those listed above.
- If the GHCR package already exists, give the repository write access to it: in the package's settings, under **Manage Actions access**.
- GoReleaser pushes images **before** the GitHub release is published, including for `nightly` previews, and a failed run doesn't remove them. To leave a moving tag such as `latest` on stable releases, put it in its own `docker_manifests` entry with [`skip_push: auto`](https://goreleaser.com/customization/package/docker_manifest/), which skips versions with a prerelease suffix. `dockers_v2` has no `skip_push`; use a tag such as `'{{ if not .Prerelease }}latest{{ end }}'`, as empty tags are ignored.
- The workflow sets up neither QEMU nor a Buildx builder, so a Dockerfile can't `RUN` commands for an architecture other than the runner's.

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
