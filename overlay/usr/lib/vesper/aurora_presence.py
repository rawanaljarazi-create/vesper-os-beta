"""Aurora presence seam (v1 is offline-first).

v1 stores nothing on the network. Friends, invites and online presence are a
later Supabase-backed layer: keep calling these functions so v2 can replace
the bodies without changing the console or the home UI.
"""

def backend():
    return {"kind": "local", "online": False, "version": 1}


def list_friends():
    return []


def get_presence(_user=None):
    return {"state": "offline", "title": None}


def publish_presence(_state, _title=None):
    return get_presence()
