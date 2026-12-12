"""VesperCore — VesperOS NEXT modular userspace (HongMeng-inspired hybrid).

Linux stays the kernel. VesperOS's own system features run as small,
separately sandboxed services that only talk to each other through one
capability-checked IPC bus (vespercore-bus). A crashing service is restarted
by systemd on its own; the bus, the desktop and the other services keep going.
"""
import os

VERSION = "5.0.0-alpha1"
SOCKET = os.environ.get("VESPERCORE_SOCKET", "/run/vespercore/bus.sock")
POLICY = os.environ.get("VESPERCORE_POLICY", "/usr/share/vespercore/policy.json")
DRYRUN = os.environ.get("VESPERCORE_DRYRUN") == "1"
