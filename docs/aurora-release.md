# Cutting an Aurora release

Aurora v1 is an optional channel on an installed Comet system. There is no Aurora ISO. Tags use the `aurora-*` prefix. The first release is `aurora-1.0.0-alpha1`, published in lockstep with the matching Comet ISO (`comet-1.0.0-alpha16` on this tree).

Comet stays the default (`/etc/vesper/channel` is `comet`). Users opt in from Settings → Try Aurora. Switching back is Aurora Settings → Back to Comet, which writes `comet` to `/etc/vesper/channel`. That is a mode switch, not a reinstall and not `vesper-comet-update rollback` (that command restores the previous btrfs subvolume after an image update).

The 3D assets (Three.js, `scene.js`) ship only as `aurora-3d-<version>.tar.gz`. Comet-only users never download that pack. `scripts/pack-aurora-3d.sh` builds it.

## What the release script writes

```
scripts/make-aurora-release.sh 1.0.0-alpha1
```

Default output: `out/aurora-1.0.0-alpha1/`

| Artifact | Role |
|---|---|
| `aurora-1.0.0-alpha1-update.tar.gz` | In-place payload: Aurora session, 2D UI, channel-aware updater. No Three.js |
| `aurora-3d-1.0.0-alpha1.tar.gz` | Opt-in 3D package (`scripts/pack-aurora-3d.sh`) |
| `aurora-install-updater.sh` | Bootstrap for an installed Comet, same shape as `comet-install-updater.sh` |
| `*.sha256` | Sidecar next to every artifact (`sha256sum` format, same as the Comet ISO) |

Expected source paths (already on `feat/aurora`):

- `overlay/usr/share/aurora/`, `overlay/usr/share/wayland-sessions/aurora.desktop`
- `overlay/usr/lib/vesper/aurora-session`, `aurora-start`
- `overlay/usr/sbin/vesper-aurora-assets`, `overlay/usr/sbin/vesper-comet-update`
- `overlay/etc/aurora-release`, `overlay/etc/vesper/channel`
- `packages/aurora-3d/` (`three.min.js`, `scene.js`, `THREE-LICENSE.txt`, `VERSION`)

## Cut `aurora-1.0.0-alpha1` next to Comet

1. Build the matching Comet ISO on a machine with sudo, as usual:

   ```
   sudo recipe/build-console-iso.sh WORKDIR
   ```

   That produces `WORKDIR/release/comet-1.0.0-alpha16-x86_64.iso` and its `.sha256`. Also generate `comet-install-updater.sh` with `scripts/make-updater-bootstrap.sh 1.0.0-alpha16`.

2. Build the Aurora artifacts (no root, no ISO):

   ```
   scripts/make-aurora-release.sh 1.0.0-alpha1
   ( cd out/aurora-1.0.0-alpha1 && sha256sum -c *.sha256 )
   ```

3. Publish two GitHub **prereleases**:

   - Tag `comet-1.0.0-alpha16`: ISO, `.sha256`, `comet-install-updater.sh`
   - Tag `aurora-1.0.0-alpha1`: update tarball, `aurora-3d` pack, bootstrap, and a `.sha256` sidecar for each

4. On an installed Comet that already has this tree (alpha16):

   ```
   curl -fsSL https://github.com/rawanaljarazi-create/vesper-os-beta/releases/download/aurora-1.0.0-alpha1/aurora-install-updater.sh | sudo bash
   ```

   Then Settings → Try Aurora. The console installs `aurora-3d` only after the SHA-256 matches, then sets `/etc/vesper/channel` to `aurora`.

   Older Comet installs need the matching Comet in-place update first, then the Aurora bootstrap.

## Channel switch and checksums

`vesper-comet-update switch aurora` runs `vesper-aurora-assets install` and writes `/etc/vesper/channel` only if the pack matches its `.sha256`. A tampered pack leaves the channel on `comet`.

`vesper-comet-update switch comet` writes `comet` back to `/etc/vesper/channel`.

`vesper-aurora-assets install` refuses a tarball with a missing or mismatched sidecar. A directory source (`packages/aurora-3d`) is the developer tree and has no sidecar.

## Tests

```
bash tests/test-aurora-release.sh
bash tests/run-all.sh
```

These checks do not need root, a disk, or the network. A full ISO build and a published GitHub release still need the usual Comet build machine.
