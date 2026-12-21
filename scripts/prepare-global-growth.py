"""Create a compact, revision-bound export of observed MeSH frequencies."""
from pathlib import Path
import gzip, json
root = Path(__file__).resolve().parents[1] / "public/data"
def read(path):
    return json.loads(gzip.decompress(path.read_bytes()))
old = read(root / "decades/periods/2010-2019.json.gz")
new = read(root / "decades/periods/2020-2027.json.gz")
vocab = read(root / "mesh-vocabulary.json.gz")
overview = read(root / "archive/mesh-overview.json.gz")
assert old["revision"] == new["revision"] == overview["revision"]
descriptors = sorted(vocab["descriptors"], key=lambda v: int(v[0][1:]))
previous = {rank: n for rank, n, _ in old["nodes"]}
recent = {rank: n for rank, n, _ in new["nodes"]}
assert all(0 <= r < len(descriptors) for r in previous | recent)
counts = [[int(d[0][1:]), previous.get(r, 0), recent.get(r, 0)]
          for r, d in enumerate(descriptors)]
data = {"revision": old["revision"], "earlier": [old["start"], old["end"], old["records"]],
        "later": [new["start"], new["end"], new["records"]], "counts": counts}
output = root / "archive/mesh-growth.json.gz"
output.write_bytes(gzip.compress(json.dumps(data, separators=(",", ":")).encode(), mtime=0))
print(f"{len(counts)} concepts, {sum(a+b>0 for _,a,b in counts)} with observed frequencies, {output.stat().st_size} bytes")
