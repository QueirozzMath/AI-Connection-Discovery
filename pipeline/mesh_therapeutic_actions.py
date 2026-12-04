"""Compile descriptor IDs mapped by NLM to a Therapeutic Uses pharmacological action."""
import gzip
import json
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

with gzip.open("public/data/mesh-vocabulary.json.gz", "rt") as handle:
    therapeutic = {row[0] for row in json.load(handle)["descriptors"]
                   if any(tree.startswith("D27.505.954") for tree in row[2])}
members = set()
for _, action in ET.iterparse(sys.argv[1], events=("end",)):
    if action.tag == "PharmacologicalAction":
        if action.findtext("DescriptorReferredTo/DescriptorUI") in therapeutic:
            members.update(node.text for node in action.findall(".//Substance/RecordUI")
                           if node.text and node.text.startswith("D"))
        action.clear()
if not members:
    raise ValueError("No therapeutic action mappings in input")
Path("src/lib/mesh-therapeutic-2026.json").write_text(json.dumps(sorted(members))+"\n")
