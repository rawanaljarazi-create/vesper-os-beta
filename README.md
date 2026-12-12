# VesperOS NEXT (5.x) — Phase 1

VesperOS NEXT keeps the VesperOS identity (evening palette, wallpapers, logo) and moves
the base to **Ubuntu LTS + systemd + GNOME**, with **VesperCore** on top: a HongMeng-inspired
hybrid userspace where VesperOS's own system features run as small, separately sandboxed
services that talk only through one capability-checked IPC bus.

Status: Phase 1, local only. Nothing here has been published. No ISO has been built yet.

## Layout

| Path | What |
|---|---|
| `recipe/` | `build-rootfs.sh` (mmdebstrap, Ubuntu 26.04 LTS by default) + package lists. `--plan` downloads nothing |
| `overlay/etc/vesper-release` | `VESPER_BASE=ubuntu`, `VESPER_MAJOR=5` marker |
| `overlay/usr/bin/vesper-update` | 5.x updater: snapshot then apt; refuses anything not ubuntu/5 |
| `overlay/etc/dconf/db/vesper.d/`, `overlay/usr/share/gnome-shell/extensions/vesper-shell@vesperos.org/` | Vesper Shell defaults + extension (Gaussian blur on panel, dash, overview) |
| `overlay/usr/share/plymouth/themes/vesper/` | Boot splash: logo fade, 36-frame spinner, progress line, styled LUKS prompt |
| `overlay/usr/lib/vespercore/`, `overlay/usr/bin/vesper-core` | VesperCore bus, policy, services: containers, settings, snapshots, backups, pairing, recovery, setup |
| `overlay/usr/share/vespercore/policy.json` | Which callers get which capabilities |
| `overlay/usr/lib/systemd/system/vespercore-*.service` | One hardened unit per service (`Restart=on-failure`, no shared state) |
| `overlay/usr/bin/vesper-oobe`, `overlay/usr/share/vesper-oobe/` | First-boot setup (GTK4 + WebKitGTK 6, shown with cage before GDM) |
| `overlay/usr/sbin/vesper-install-next` | Installer back end: `fresh` and `keep-home` (4 → 5 without touching /home) |
| `overlay/usr/lib/vesper/recovery/`, `overlay/etc/grub.d/41_vesper-recovery` | Standalone recovery: own frozen kernel + initramfs + menu |
| `overlay/usr/lib/vesper/vesper-next-firstboot` | One-shot cleanup after a keep-home upgrade |
| `bridge-4.0.10/` | Staged VesperOS 4.0.10 bits: `vesper-prepare-next`, the 4.x `vesper-update` base guard, `/etc/vesper-release` |
| `scripts/gen-assets.py` | Builds the logo, blurred backdrop and Plymouth images from the real VesperOS 4 assets |
| `tests/run-all.sh` | All checks (no network, no root needed) |

## Upgrading 4.x → 5 without losing files

1. Install 4.0.10 on VesperOS 4, then run `doas vesper-prepare-next`. It exports accounts, Wi-Fi,
   the Flatpak list, Vesper settings and container definitions to `/home/.vesper-migrate`
   with a SHA-256 manifest. Add `--grub --iso FILE` to skip the USB: it stages the installer
   in `/vesper-next-stage` and adds a one-time GRUB entry that boots it into RAM (`toram`).
2. The installer's **Upgrade / Keep /home** mode clears only the old Alpine system around
   `/home`. It keeps `/var/lib/machines` and `/var/lib/flatpak` by renaming them, unpacks NEXT,
   restores your user and password, Wi-Fi and settings, writes a fresh GRUB config and deletes
   `/vesper-next-stage`. It checks that `/home` is unchanged before it finishes.
3. On first boot, `vesper-next-firstboot` reinstalls missing Flatpaks, confirms the stage is
   gone, and removes `/home/.vesper-migrate`.

4.x and 5.x never cross-update. Each `vesper-update` refuses releases from the other base.
