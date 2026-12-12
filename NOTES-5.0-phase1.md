# VesperOS NEXT — Phase 1 notes

Done locally and verified by `tests/run-all.sh`:
- Base recipe (Ubuntu 26.04 LTS "resolute", GNOME minimal, no snaps), `--plan` only. Nothing downloaded or built.
- `/etc/vesper-release` marker. The 5.x updater guard and the 4.0.10 updater guard both have tests.
- Plymouth theme, Vesper Shell (dconf + blur extension), OOBE, VesperCore, installer, recovery, first-boot cleanup.
- VesperCore runs live in tests: routing, capability denial, owner check, a killed service returning "unavailable" while the others keep answering, and a restart.
- Migration has an end-to-end test in a temp dir: prepare (USB and GRUB-to-RAM), keep-home swap with a byte-identical /home, then first boot.

Not done yet (Phase 2):
- Real `mmdebstrap` rootfs build, squashfs, and casper ISO with the "Upgrade / Keep /home" boot option wired to `vesper-install-next keep-home`.
- Port `vesper-container` and Vesper Settings (`vesper-settings`) from OpenRC/Hyprland to systemd-nspawn/GNOME. VesperCore already wraps `/usr/lib/vesper/vesper-container`.
- A graphical front end for the installer. `vesper-install-next` is the back end it will drive.
- Testing on a VM and on real hardware: Plymouth rendering, GNOME 50 blur, the LUKS prompt, recovery boot.
- Upgrades done in place keep their ext4 root. That means rsync snapshots, and recovery lives in `/recovery` on the root partition. Only fresh installs get the separate 1.5 GB recovery partition and btrfs.
