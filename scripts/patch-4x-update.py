
src = open("/workspace/vesper-os/overlay/usr/local/bin/vesper-update").read()
s = src.replace('SCRIPT_VERSION="4.0.9"', 'SCRIPT_VERSION="4.0.10"', 1)
guard = '''
# --- 4.0.10: base guard. VesperOS 5 (NEXT) is Ubuntu-based; it must never be
# installed over an Alpine 4.x system by this updater. Move with vesper-prepare-next.
tag_major() { printf '%s' "$1" | sed 's/^[vV]//; s/[^0-9].*//'; }
release_is_next() {
	# $1 = tag or version, $2 = release JSON file (optional)
	_mj=$(tag_major "$1")
	[ -n "$_mj" ] && [ "$_mj" -ge 5 ] && return 0
	[ -n "${2:-}" ] && [ -f "$2" ] && grep -q 'VESPER_BASE=ubuntu' "$2" && return 0
	return 1
}
guard_release_base() {
	if release_is_next "$REL_VERSION" "$WORKDIR/release.json"; then
		die "release $REL_VERSION is VesperOS NEXT (Ubuntu base); vesper-update on 4.x never crosses bases. To move to NEXT without losing files: doas vesper-prepare-next"
	fi
}
'''
anchor = "build_matches() {"
assert anchor in s
s = s.replace(anchor, guard.lstrip("\n") + "\n" + anchor, 1)
old = '\t\t\t_v=$(norm_ver "$_t")\n\t\t\t[ -n "$_v" ] || continue\n'
assert old in s
s = s.replace(old, old + '\t\t\trelease_is_next "$_v" && continue\n', 1)
n = 0
for a in ['\tlog "rollback target: $REL_VERSION', '\tlog "latest release: $REL_VERSION']:
    assert a in s, a
    s = s.replace(a, '\tguard_release_base\n' + a, 1); n += 1
open("/workspace/vesper-os-next/bridge-4.0.10/overlay/usr/local/bin/vesper-update", "w").write(s)
print("patched", n)
