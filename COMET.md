# Comet 1.0.0-alpha16 (built on VesperOS NEXT)

Comet is the living-room / TV game console edition of VesperOS NEXT. It boots into a fullscreen,
controller-first console UI and keeps the GNOME desktop one switch away ("Desktop mode").

Build: `sudo recipe/build-console-iso.sh WORKDIR` → `WORKDIR/release/comet-1.0.0-alpha16-x86_64.iso` (label `COMET`).
Branding is one set of variables at the top of the script: `BRAND`, `VERSION`, `LABEL`, `SLUG`.

| Piece | Where |
|---|---|
| Session | `usr/share/wayland-sessions/vesper-console.desktop` → labwc → `/usr/bin/vesper-console` (GTK4 + WebKitGTK 6) |
| UI | `usr/share/vesper-console/` (Home, Library, Media, Stats, Get Apps, Settings; 4 color themes) |
| Sound | `scripts/gen-console-audio.py` synthesizes all UI sounds and 3 menu tracks (FM e-piano, bells, detuned pads, chorus, convolution reverb). GStreamer → PipeWire, separate music/SFX toggles and volumes, custom menu track from ~/Music |
| Controllers | evdev in the console process (Xbox, DualShock/DualSense, Joy-Con/Pro via hid-nintendo); udev uaccess rules for hidraw/uinput (Steam Input) |
| VesperCore `games` | sandboxed service: library scan of ~/Games/<system> + Steam manifests, validated launch plans, per-user play time, controller profiles |
| Emulators | RetroArch + cores preinstalled (started with usr/share/vesper-console/retroarch-comet.cfg); shadPS4, Ryubing, Steam, Heroic, Lutris, Plex HTPC from Flathub on demand; Xenia Canary Linux build from the official GitHub releases on demand |
| Media | YouTube TV web UI and Plex web in kiosk windows (controller mapped to keys; Home/View returns), local music player |
| Updates | `usr/sbin/vesper-comet-update` (Settings → Check for updates): checks the GitHub releases of the repo for `comet-*` tags (pre-releases included, public API, no token), downloads the ISO with progress, checks its `.sha256`, takes a btrfs snapshot, unpacks the new system into a new subvolume next to `@`, carries over accounts, Wi-Fi, Flatpaks, play stats and machine settings, rebuilds initramfs + GRUB, runs the apt package update, then swaps it in as `@` (the old system stays as `@prev-*` for Undo). `/home` is a separate partition and is never touched. Runs as `vesper-comet-update@apply.service` / `@rollback.service` (polkit: active local user, those two units only). Source override: `/etc/vesper/comet-update.conf` |
| Modes | `vesper-mode@desktop|console|aurora.service` (polkit: active local user only) |
| Aurora | Optional second channel. See **Aurora** below. Comet stays the default. |
| Cover art | usr/lib/vesper/comet_covers.py, run by the console process (the sandboxed games service has no network). Order: your own art next to the game (cover.png/jpg, <game name>.png/jpg, covers/<game name>.png), art embedded in the dump (PS4 sce_sys/icon0.png, Switch homebrew .nro icon, STFS thumbnail, image inside an NSP), the local cache ~/.cache/comet/covers, then online with no API key: Steam library art (library_600x900) for Steam games, libretro-thumbnails (Named_Boxarts, then Named_Titles, then Named_Snaps) for retro systems. Games without art get a clean title card. No art is bundled |
| Self-test | Only in COMET_TEST=1 builds: vesper.test=1 on the kernel command line drives the UI with a virtual Xbox pad, creates empty test games named like real dumps, and prints VCTEST lines on ttyS0. Release images contain no self-test and no test games |

Legal: Comet never bundles or downloads console firmware, BIOS files, keys or games. Users bring their own dumps.
Xbox One is left out because no usable emulator exists.

## Changes in 1.0.0-alpha2
- Removed the generated placeholder/demo games. The library only shows games you add.
- Real cover art (see "Cover art" above). Switch commercial dumps keep their icon encrypted, and Comet never touches keys, so they get a cover from your own art only.
- Empty library: a clean "Add your games" panel instead of fake tiles.

## Aurora (optional channel, 1.0.0-alpha1)

Aurora is an optional second OS channel next to Comet, built on the same VesperOS NEXT system. Users opt in from Comet Settings → **Try Aurora**. Comet stays the default. There is no standalone Aurora ISO in v1: delivery is an in-place switch (and later `aurora-*` updates) from an installed Comet.

| Piece | Where |
|---|---|
| Session | `usr/share/wayland-sessions/aurora.desktop` → labwc → `/usr/bin/vesper-console` with `VESPER_CHANNEL=aurora` |
| UI | `usr/share/aurora/` — 2D home menu, or the immersive 3D space when the opt-in package is installed |
| 3D package | `packages/aurora-3d/` (vendored Three.js r160 + `scene.js`). **Not** copied into the Comet ISO. Installed by `vesper-aurora-assets` to `/usr/share/aurora-3d` or `~/.local/share/aurora-3d` |
| Homes | Settings / Y switches **2D menu** and **3D space**. No WebGL2, missing assets, or `COMET_TIER=2d` / `comet.tier=2d` stays on 2D |
| 3D | White studio space. Physical game cases (front, spine, back, thickness) on a light reflective floor. Thick refractive glass partitions, PBR + PMREM environment, planar floor reflection on High. WASD + Pointer Lock mouse-look; gamepad left stick moves, right stick looks. A / click opens a portal and the camera dives through, then the existing launch plan starts the real game |
| 2D icons | The 2D home renders the same 3D case and app models into small WebGL views |
| Plaza | White open plaza, edge-docked 3D system icons, speech-bubble prompt from the real library. Floor slots reserved for later friend avatars; v1 shows no people |
| Quality | Auto Low/High. Force with env `COMET_TIER=low\|high\|2d` or kernel arg `comet.tier=`. FPS overlay is toggleable in Aurora Settings |
| Back | Home / Guide, Esc, or Aurora Settings → Back to Comet |
| Updates | `/etc/vesper/channel` is `comet` or `aurora`. The updater looks at `comet-*` or `aurora-*` GitHub tags. Rollback to Comet is a mode switch, not a disk wipe. Release artifacts: `docs/aurora-release.md` |
| Backend | Offline-first. `usr/lib/vesper/aurora_presence.py` is the empty seam for a later friends/presence layer. No network backend in v1 |
| Empty library | Clean **Add your games** state. No stub or demo tiles |

Force a tier: `COMET_TIER=low`, `COMET_TIER=high`, or `COMET_TIER=2d`. Same values work as `comet.tier=` on the kernel command line.

## Changes in 1.0.0-alpha16
- Menu music waits until the web UI has actually painted (WebKit `load-changed` FINISHED plus a first-paint signal from the page). GTK `map` can fire 40–60s earlier under slow QEMU. Applies to Comet and Aurora.
- Optional Aurora channel: session, 2D/3D home, opt-in 3D package, updater/mode switch, rollback to Comet.
- Session table now names labwc (cage is discontinued).

## Changes in 1.0.0-alpha15
- Game Mode music no longer starts until the console window is mapped. A GDM or session probe cannot leak lobby/breeze/bloom.ogg onto a VesperOS desktop boot.
- The shared overlay now defaults GDM and the live user to GNOME (`gnome.desktop`). The Comet ISO build and installer put `vesper-console` back, so Play Comet still auto-starts Game Mode.

## Changes in 1.0.0-alpha8
- Get Apps: installing an app no longer opens the "Comet is installed / Restart now" sheet of the disk installer. App installs report on their own channel, stay in the app's sheet with progress, and when they finish the sheet switches to Open and the tile loses its Get badge. No restart is needed.
- Xenia Canary download fixed: upstream renamed the Linux asset (now `xenia_canary_linux.tar_.xz`), so the old fixed URL returned 404. Comet now reads the real asset name from the latest official release and falls back to the known names. The archive is unpacked by Python, so the missing `xz` tool no longer breaks it.
- Ryubing: Flathub marked io.github.ryubing.Ryujinx end-of-life and installing it now lands as app.ryujinx.Ryujinx. The install itself succeeded, but Comet looked for the old id, so the sheet went back to Install and the tile kept its Get badge. Comet now installs app.ryujinx.Ryujinx, still recognises the old id if it is present, and launches whichever id is installed.

## Changes in 1.0.0-alpha7
- **Install Comet to disk, with only the controller.** On the live USB, Settings now starts with "Install Comet to disk" and "Repair installed Comet". The first lists the internal disks (model, size, what is on them), never the USB you booted from, asks for a red "everything on this disk will be erased" confirmation (Cancel is selected first), then shows a progress screen and ends with "Restart now". Arrow keys + Enter work as well as the pad. The root work runs as `vesper-comet-install@fresh-<disk>|repair-<disk>.service` (`usr/sbin/vesper-comet-install`, a thin wrapper around `vesper-install-next`); polkit lets the active local user start only those units, and the wrapper refuses anything but the live USB and a disk it lists itself.
- **Repair installed Comet.** `vesper-install-next repair --disk /dev/X` finds the partitions a fresh install made, clears only the system (btrfs `@`, `/boot`, the bootloader), unpacks the Comet image again and keeps `/home`. First-boot setup runs on the next start. Not for encrypted installs (reinstall those).
- **The installed system is Comet.** The installer always copied Comet's own squashfs, but then applied VesperOS steps on top: it forced the VesperOS Plymouth theme, used the VesperOS boot entry and recovery names, and the first-boot setup could lose a race with the GDM login screen (alpha 6 already made `vesper-oobe` a oneshot before the display manager). Now a Comet image keeps its Plymouth splash, boots as "Comet" (boot entry, recovery entry, EFI folder, plus the removable-media fallback), and, after setup creates the account, `setup.finish` turns on GDM auto-login for that account with the console as the session, so a fresh install goes: setup screen, account, Comet.
- Install progress comes from `unsquashfs -percentage` and a few step markers (JSON in `/run/vesper-comet-install/status.json`).
- Tests: `tests/test-comet-install.sh filesystem.squashfs` (image is Comet, de-live + Comet steps on an unpacked tree, setup finish enables the console autologin, wrapper dry run).

## Changes in 1.0.0-alpha6
- Settings scrolls to the bottom. Moving focus used to scroll the page to the top of the focused item's parent; for tiles that is their row, but every Settings item sits in one shared list, so the page never moved and the lower items (Desktop mode, About) stayed hidden below the screen edge. Focus now scrolls the focused item (or tile row) fully into view with smooth scrolling on every tab, keeping clear of the hint bar.
- System updates in place: Settings → Check for updates shows the installed version, finds the newest Comet release on GitHub (pre-releases included), shows its notes, downloads and verifies the ISO, and installs it next to the current system without wiping the disk. /home, the user account and password, Wi-Fi, Comet settings, play stats, covers and Flatpaks are kept. A snapshot is taken first; "Undo last update" (or Recovery) brings the previous system back. It also runs the normal package update. It refuses to run from the live USB or without a network, and stops cleanly when the disk is too full.
- Needs the btrfs layout of a fresh install (`vesper-install-next fresh`). Installs of alpha 5 or older do not have the updater: reinstall once from the alpha 6 USB, and later releases update in place.

## Changes in 1.0.0-alpha5
- RetroArch now takes the keyboard. Its default input driver is `x` (X11), but Comet runs RetroArch as a native Wayland client under cage with no X11 window, so it never received a key: arrows, Enter, Esc and F1 did nothing. Comet now starts RetroArch with `--appendconfig /usr/share/vesper-console/retroarch-comet.cfg` (input driver `wayland`, udev gamepads, Home quits with a single press, Esc is B (back), Debian's paths repeated so a minimal user config still works). The settings apply on top of the user's own `~/.config/retroarch/retroarch.cfg`, which RetroArch no longer rewrites on exit.
- While RetroArch is on screen the gamepad belongs to it (the hidden home screen no longer reacts to the same presses), and Home (keyboard Home key, or the pad's Home button) closes RetroArch and returns to Comet Home. Esc is B (back in menus). You can also pick Quit in RetroArch's menu.

## Changes in 1.0.0-alpha4
- Selected home-screen tiles no longer turn solid white: each tile now carries its own colour gradient, and the pulsing brightness ("shine") animation, `backdrop-filter` and `will-change` were removed from the selected tile. The scale-up, selection ring and transitions are unchanged.

## Changes in 1.0.0-alpha3
- Keyboard Home / Esc / Backspace and controller Home / View / B now always leave the YouTube/Plex offline page: keys are handled by GTK in the capture phase of every Comet window, so they no longer depend on which web view has focus. On a live YouTube/Plex page, Home leaves; Esc/Backspace stay the app's own Back.
- Home-screen window re-takes keyboard focus whenever it becomes active again (after closing a web app or game).
- Wired networking: NetworkManager now manages Ethernet (Ubuntu's default left it to netplan, which Comet does not ship), so the live image gets DHCP + DNS on a wired link.
