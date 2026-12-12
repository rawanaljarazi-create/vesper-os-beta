// vesper-oobe front end. Talks to the GTK host through window.webkit.messageHandlers.vesper.
"use strict";
const ORDER = ["welcome", "account", "network", "extras", "ready"];
let cur = 0, migrated = null, pending = {}, seq = 0;

function host(op, args) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending[id] = { resolve, reject };
    const h = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.vesper;
    if (h) h.postMessage(JSON.stringify({ id, op, args: args || {} }));
    else setTimeout(() => window.vesperReply(id, JSON.stringify(PREVIEW[op] || { ok: true, result: null })), 50);
  });
}
// Preview data when opened in a plain browser (design review only).
const PREVIEW = { state: { ok: true, result: { migrated_user: null } },
  wifi: { ok: true, result: [{ ssid: "Home", signal: 82, secure: true }, { ssid: "Cafe", signal: 40, secure: false }] },
  fingerprint: { ok: true, result: { reader: false } } };
window.vesperReply = (id, json) => {
  const p = pending[id]; if (!p) return; delete pending[id];
  const r = JSON.parse(json); r.ok ? p.resolve(r.result) : p.reject(new Error(r.error || "failed"));
};

function show(i) {
  cur = Math.max(0, Math.min(ORDER.length - 1, i));
  document.querySelectorAll(".page").forEach(p => p.classList.toggle("active", p.id === ORDER[cur]));
  document.querySelectorAll(".steps span").forEach((s, k) => s.classList.toggle("on", k <= cur));
  if (ORDER[cur] === "network") scanWifi();
}
document.querySelectorAll("[data-next]").forEach(b => b.onclick = () => show(cur + 1));
document.querySelectorAll("[data-back]").forEach(b => b.onclick = () => show(cur - 1));
const $ = id => document.getElementById(id);

host("state").then(s => {
  if (s && s.migrated_user) {
    migrated = s.migrated_user;
    $("migrated-name").textContent = migrated;
    $("account-migrated").hidden = false; $("account-form").hidden = true;
  }
}).catch(() => {});

$("account-next").onclick = async () => {
  if (migrated) return show(cur + 1);
  const u = $("username").value.trim(), p = $("password").value, p2 = $("password2").value;
  const err = $("account-error"); err.textContent = "";
  if (!/^[a-z_][a-z0-9_-]{0,31}$/.test(u)) return err.textContent = "Usernames use lowercase letters, digits, - and _.";
  if (p.length < 4) return err.textContent = "Use at least 4 characters for the password.";
  if (p !== p2) return err.textContent = "The passwords don't match.";
  $("account-next").disabled = true;
  try {
    await host("create_user", { user: u, fullname: $("fullname").value.trim(), password: p });
    const hn = $("hostname").value.trim(); if (hn) await host("set_hostname", { hostname: hn });
    show(cur + 1);
  } catch (e) { err.textContent = e.message; }
  $("account-next").disabled = false;
};

let chosen = null;
async function scanWifi() {
  const list = $("net-list"); list.innerHTML = "";
  try {
    const nets = await host("wifi");
    $("net-status").textContent = nets.length ? "Choose a network, or skip if you're on Ethernet." : "No Wi-Fi networks found. You can connect later.";
    nets.forEach(n => {
      const li = document.createElement("li");
      li.innerHTML = "<span></span><small></small>";
      li.firstChild.textContent = n.ssid; li.lastChild.textContent = (n.secure ? "secured · " : "") + n.signal + "%";
      li.onclick = () => { chosen = n; list.querySelectorAll("li").forEach(x => x.classList.remove("sel")); li.classList.add("sel");
        $("net-ssid").textContent = n.ssid; $("net-pass").hidden = !n.secure; if (!n.secure) join(); };
      list.appendChild(li);
    });
  } catch (e) { $("net-status").textContent = "Wi-Fi is unavailable right now. You can connect later from the top bar."; }
}
async function join() {
  $("net-status").textContent = "Connecting to " + chosen.ssid + "…";
  try { await host("wifi_connect", { ssid: chosen.ssid, psk: $("net-psk").value }); $("net-status").textContent = "Connected to " + chosen.ssid + "."; $("net-pass").hidden = true; }
  catch (e) { $("net-status").textContent = "Couldn't connect: " + e.message; }
}
$("net-join").onclick = join;

host("fingerprint").then(f => {
  $("fp-status").textContent = f.reader ? "Reader found. You'll enroll a finger the first time you open Settings → Users." : "No supported reader found. You can add one later.";
  $("fp-on").checked = !!f.reader; $("fp-on").disabled = !f.reader;
}).catch(() => { $("fp-status").textContent = "No supported reader found."; $("fp-on").disabled = true; });

$("extras-next").onclick = async () => {
  try { await host("extras", { fingerprint: $("fp-on").checked, snapshots: $("snap-on").checked, pairing: $("pair-on").checked }); } catch (e) {}
  show(cur + 1);
};
$("finish").onclick = async () => { $("finish").disabled = true; try { await host("finish"); } catch (e) { $("finish").disabled = false; } };
