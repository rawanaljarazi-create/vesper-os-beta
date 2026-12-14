# Comet 1.0.0-alpha1 (built on VesperOS NEXT)

Comet is the living-room / TV game console edition of VesperOS NEXT. It boots into a fullscreen,
controller-first console UI and keeps the GNOME desktop one switch away ("Desktop mode").

Build: `sudo recipe/build-console-iso.sh WORKDIR` → `WORKDIR/release/comet-1.0.0-alpha1-x86_64.iso` (label `COMET`).
Branding is one set of variables at the top of the script: `BRAND`, `VERSION`, `LABEL`, `SLUG`.

| Piece | Where |
|---|---|
| Session | `usr/share/wayland-sessions/vesper-console.desktop` → cage kiosk → `/usr/bin/vesper-console` (GTK4 + WebKitGTK 6) |
| UI | `usr/share/vesper-console/` (Home, Library, Media, Stats, Get Apps, Settings; 4 color themes) |
| Sound | `scripts/gen-console-audio.py` synthesizes all UI sounds and 3 menu tracks (FM e-piano, bells, detuned pads, chorus, convolution reverb). GStreamer → PipeWire, separate music/SFX toggles and volumes, custom menu track from ~/Music |
| Controllers | evdev in the console process (Xbox, DualShock/DualSense, Joy-Con/Pro via hid-nintendo); udev uaccess rules for hidraw/uinput (Steam Input) |
| VesperCore `games` | sandboxed service: library scan of ~/Games/<system> + Steam manifests, validated launch plans, per-user play time, controller profiles |
| Emulators | RetroArch + cores preinstalled; shadPS4, Ryubing, Steam, Heroic, Lutris, Plex HTPC from Flathub on demand; Xenia Canary Linux build from the official GitHub releases on demand |
| Media | YouTube TV web UI and Plex web in kiosk windows (controller mapped to keys; Home/View returns), local music player |
| Modes | `vesper-mode@desktop|console.service` (polkit: active local user only) |
| Self-test | `vesper.test=1` on the kernel command line drives the UI with a virtual Xbox pad and prints `VCTEST` lines on ttyS0 |

Legal: Comet never bundles or downloads console firmware, BIOS files, keys or games. Users bring their own dumps.
Xbox One is left out because no usable emulator exists.
