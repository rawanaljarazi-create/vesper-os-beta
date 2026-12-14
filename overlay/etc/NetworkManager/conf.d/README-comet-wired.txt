# Comet: NetworkManager manages wired (Ethernet) links and connects them with DHCP automatically.
# Ubuntu defaults leave Ethernet to netplan (usr/lib/NetworkManager/conf.d/10-globally-managed-devices.conf),
# and Comet ships no netplan file, so the wired link was never brought up (no IP, no DNS).
# The empty 10-globally-managed-devices.conf beside this file masks that default.
