"""Copies SprigCast's Critter Catch stage films into StreamBridge's overlay (user 2026-12-23: "update everywhere that
uses critters to match the new design and animation for critter catch ... create the 3d baskets").

The films are SprigCast's own (drawn in Blender by tools/critter_art/models there): small AV1 films with the colour on
the left half and the cut-out on the right, every move one after another. This copies them as they are and writes
overlays/browser/critter-stage/stage.json: each film's size, feet, moves and, for a critter, its colour pairs (plain
-> Glimmer) so the overlay can colour a Glimmer the way SprigCast does.

Run with a SprigCast checkout's own environment (it reads the drawn critters for their colours):
    cd <sprigcast> && QT_QPA_PLATFORM=offscreen uv run python <streambridge>/tools/critter-stage/import_from_sprigcast.py <sprigcast> <streambridge>
"""
import json
import shutil
import sys
from pathlib import Path

sprigcast, streambridge = Path(sys.argv[1]), Path(sys.argv[2])
sys.path.insert(0, str(sprigcast / "src"))
from sprigcast import critter_rig  # noqa: E402

stage = sprigcast / "src" / "sprigcast" / "store" / "assets" / "critters" / "stage"
out = streambridge / "overlays" / "browser" / "critter-stage"
out.mkdir(parents=True, exist_ok=True)
index = json.loads((stage / "stage.json").read_text(encoding="utf-8"))
kept = {}
for name, known in sorted(index.items()):
    if not known:
        continue
    shutil.copyfile(stage / f"{name}.webm", out / f"{name}.webm")
    entry = {key: known[key] for key in ("size", "foot", "actions", "tall", "half") if key in known}
    if not name.startswith("basket-"):
        drawn = critter_rig.rig(name)
        entry["glimmer"] = [[list(a), list(b)] for a, b in (critter_rig._palette(drawn) if drawn is not None else [])]
    kept[name] = entry
(out / "stage.json").write_text(json.dumps(kept, separators=(",", ":")) + "\n", encoding="utf-8")
print(f"{len(kept)} films")
