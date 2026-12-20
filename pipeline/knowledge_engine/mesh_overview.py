"""Build a compact annual overview with every current MeSH descriptor."""
import argparse
import gzip
import hashlib
import json
from math import sqrt
from pathlib import Path

from .compact_export import save_gzip
from .scale import atomic_json


def read_gzip(path):
    with gzip.open(path, "rt") as file:
        return json.load(file)


def export(atlas, neighborhoods, vocabulary, output):
    manifest = json.loads((atlas / "manifest.json").read_text())
    official = json.loads((neighborhoods / "manifest.json").read_text())
    catalog = manifest["catalog"]
    revision = catalog["revision"]
    vocab = read_gzip(vocabulary)
    ids = {int(row[0][1:]) for row in vocab["descriptors"]}
    if (revision != official["revision"] or len(ids) != official["descriptorCount"]
        or hashlib.sha256(vocabulary.read_bytes()).hexdigest() != official["vocabularySha256"]):
        raise ValueError("Overview source revisions do not match")

    rows = {}
    for path in sorted(neighborhoods.glob("*.json.gz")):
        data = read_gzip(path)
        if data["revision"] != revision:
            raise ValueError(f"Invalid neighborhood revision in {path.name}")
        for number, row in data["rows"].items():
            mid = int(number)
            if mid in rows:
                raise ValueError(f"Duplicate descriptor {mid}")
            rows[mid] = row
    if set(rows) != ids:
        raise ValueError("Neighborhoods must cover the entire vocabulary")
    nodes = sorted(((mid, row[0]) for mid, row in rows.items()), key=lambda row: (-row[1], row[0]))
    indices = {mid: i for i, (mid, _) in enumerate(nodes)}
    edges = {}

    def add(a, b, weight):
        if a not in rows or b not in rows:
            return
        pair = tuple(sorted((indices[a], indices[b])))
        if not 0 < weight <= min(rows[a][0], rows[b][0]) or a == b:
            raise ValueError("Invalid exact co-occurrence in overview")
        existing = edges.setdefault(pair, weight)
        if existing != weight:
            raise ValueError("Inconsistent pair weight across atlas exports")

    overview = read_gzip(atlas / manifest["periods"][0]["file"])
    if overview["meta"]["revision"] != revision or overview["meta"]["n_articles"] != official["datedRecords"]:
        raise ValueError("Overview must use the same dated PMIDs")
    for a, b, weight in overview["edges"]:
        add(int(overview["nodes"][a]["id"][1:]), int(overview["nodes"][b]["id"][1:]), weight)

    # Ensure descriptors with measured connections are represented. Normalize
    # co-occurrences by descriptor frequency to reduce generic hub bias.
    for mid, (frequency, degree, pairs) in rows.items():
        if not pairs:
            if degree:
                raise ValueError(f"Missing top neighbors for {mid}")
            continue
        other, weight = max(
            pairs, key=lambda pair: (pair[1] / sqrt(frequency * rows[pair[0]][0]), pair[1], -pair[0])
        )
        add(mid, other, weight)

    linked = {index for pair in edges for index in pair}
    if linked != {indices[mid] for mid, row in rows.items() if row[1] > 0}:
        raise ValueError("An overview descriptor with recorded edges was isolated")
    graph = {
        "revision": revision, "records": official["datedRecords"], "nodes": nodes,
        "edges": [[a, b, w] for (a, b), w in sorted(edges.items(), key=lambda item: (-item[1], item[0]))],
        "categories": overview["categories"],
    }
    output.parent.mkdir(parents=True, exist_ok=True)
    size, sha = save_gzip(output, graph)
    audit = {"revision": revision, "records": graph["records"], "nodes": len(nodes), "edges": len(edges),
             "linkedDescriptors": len(linked), "descriptorsWithRecords": sum(bool(n) for _, n in nodes),
             "bytes": size, "sha256": sha,
             "edgePolicy": "Annual atlas edges plus one cosine-normalized link per descriptor from its up to 24 most frequent neighbors",
             "vocabularySha256": official["vocabularySha256"]}
    atomic_json(output.with_suffix("").with_suffix(".audit.json"), audit)
    print(json.dumps(audit))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("atlas", "neighborhoods", "vocabulary", "output"):
        parser.add_argument(f"--{name}", type=Path, required=True)
    args = parser.parse_args()
    export(args.atlas, args.neighborhoods, args.vocabulary, args.output)
