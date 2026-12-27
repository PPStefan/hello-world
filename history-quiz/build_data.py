#!/usr/bin/env python3
"""Turn the three timeline exports into the quiz's data files.

Usage: python3 -I build_data.py ZH_DIR NL_DIR BR_DIR
Each DIR holds that timeline's events.json and geo.json.
The output (data/*.json) contains passages from the books and is not committed.
"""
import json
import os
import sys

ART = "https://claude.ai/artifact/"
CONFIG = {
    "zh": {
        "book": "Zurich: A History",
        "doc": ART + "Udvc5Yyeg4bnak3vSft2U7",
        "timeline": ART + "AscwmaK9D2FfQVHDv7jTZi",
        "tabs": ["eb9cfaa8-5008", "6e43106f-1229", "3721ce8d-0b62", "f3813d42-3a24",
                 "e8a2770c-f30c", "72648064-08dc", "e1ea2965-0f83", "cd8adee9-0f76",
                 "95abb0bf-6a06", "f3ee79b0-26c0", "42a7ecc7-bd08", "09b64043-2382",
                 "693988c8-7d48", "1a093db2-432b"],
        "bbox": (5.9, 10.55, 45.3, 47.85),
        "skip_places": {"ZH", "CH"},
    },
    "nl": {
        "book": "The Netherlands: A History in Three Hours",
        "doc": ART + "LsTqPfoFqWhUBXEJcnYXnH",
        "timeline": ART + "CgiwFQuT8iNkjG4dRfR3WD",
        "tabs": {3: "25792146-d19e", 4: "2b88eb03-75f1"},
        "bbox": (3.3, 7.25, 50.72, 53.55),
        "skip_places": {"NL", "HOL"},
    },
    "br": {
        "book": "Brazil: The Deeper History",
        "doc": ART + "RTiFnootcUwpoT7GdMLZep",
        "timeline": ART + "QDuRrdPb4Rk8Jrvwy9VK9p",
        "tabs": ["53828e4c-2ae5", "2fb6f18f-05d9", "50ce05ab-f9ef", "8499e6c8-d353",
                 "15b58254-0e6e", "4a1d35e4-a6bb", "ce5b013a-a0aa", "d3c5153d-8d94",
                 "3b8da1bc-af35", "d326d418-bd6d", "614bf460-84c0", "d5997b77-82cb",
                 "920cb906-8e53", "d254f476-e45d", "5f6f5c25-ab12", "c554c110-1539"],
        "bbox": (-74.5, -34.0, -34.0, 5.5),
        "skip_places": {"BR"},
    },
}


def map_layers(key, geo):
    """Return (kx, list of [css class, svg path]). Paths use x = lon*kx, y = -lat."""
    if key == "zh":
        return geo["kx"], ([["land", geo["country"]]]
                           + [["region", p] for p in geo["cantons"].values()]
                           + [["water", geo["lakes"]]])
    if key == "nl":
        return geo["kx"], ([["other", p] for p in geo["nb"].values()]
                           + [["land", geo["nl"]]]
                           + [["region", p] for p in geo["prov"].values()])
    return 1, [["land", geo["brazil"]], ["region", geo["others"]]]


def build(key, folder):
    cfg = CONFIG[key]
    events = json.load(open(os.path.join(folder, "events.json"), encoding="utf-8"))
    geo = json.load(open(os.path.join(folder, "geo.json"), encoding="utf-8"))
    kx, layers = map_layers(key, geo)
    west, east, south, north = cfg["bbox"]
    places = {}
    for code, (name, lat, lon) in events["places"].items():
        if code not in cfg["skip_places"] and west <= lon <= east and south <= lat <= north:
            places[code] = [name, round(lon * kx, 3), round(-lat, 3)]
    out = []
    for e in events["events"]:
        item = {"id": e["id"], "y": e["y"], "p": e["prec"], "imp": e["imp"],
                "t": e["title"], "x": e["text"], "part": e["part"],
                "sec": e.get("section") or "", "pl": e.get("place") or ""}
        for short in ("y2", "m", "d"):
            if e.get(short) is not None:
                item[short] = e[short]
        if e.get("red"):
            item["why"] = e["red"]["why"]
            item["short"] = e["red"]["short"]
        out.append(item)
    data = {"book": cfg["book"], "doc": cfg["doc"], "timeline": cfg["timeline"],
            "tabs": cfg["tabs"], "parts": events["parts"], "places": places,
            "map": {"layers": layers, "box": [round(west * kx, 3), -north,
                    round((east - west) * kx, 3), round(north - south, 3)]},
            "events": out}
    os.makedirs("data", exist_ok=True)
    with open(f"data/{key}.json", "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(",", ":"))
    print(key, len(out), "events", len(places), "places", os.path.getsize(f"data/{key}.json"), "bytes")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    for k, d in zip(("zh", "nl", "br"), sys.argv[1:]):
        build(k, d)
