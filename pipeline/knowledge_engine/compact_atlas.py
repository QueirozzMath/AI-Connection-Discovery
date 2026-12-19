"""Build a compact, resumable atlas from a verified prefix of the NLM baseline."""
from __future__ import annotations

import argparse
from concurrent.futures import FIRST_COMPLETED, ProcessPoolExecutor, ThreadPoolExecutor, wait
from multiprocessing import get_context
import fcntl
import gzip
import json
from pathlib import Path
import re
import shutil
import subprocess
import time

import pyarrow as pa
import pyarrow.parquet as pq

from .ingest import BASE, listing
from .scale import atomic_json, baseline_manifest, fetch_file
from .store import digest

SCHEMA = pa.schema([
    ("pmid", pa.uint32()), ("year", pa.int16()), ("eligible", pa.bool_()),
    ("mesh", pa.list_(pa.uint32())), ("deleted", pa.bool_()),
])
YEAR = re.compile(r"\b(\d{4})\b")
RETRACTED_TITLE = re.compile(r"retract(ed|ion)", re.I)
RETRACTED_TYPE = re.compile(r"retract|withdrawn publication", re.I)


def plain(node):
    return " ".join("".join(node.itertext()).split()) if node is not None else ""


def extract(path):
    from lxml import etree

    with gzip.open(path, "rb") as stream:
        for _, element in etree.iterparse(stream, tag=("PubmedArticle", "DeleteCitation", "PubmedBookArticle"),
                                          load_dtd=False, no_network=True, resolve_entities=False):
            if element.tag == "PubmedArticle":
                citation = element.find("MedlineCitation")
                if citation is not None and (pmid := plain(citation.find("PMID"))).isdigit():
                    article = citation.find("Article")
                    date = article.find("Journal/JournalIssue/PubDate") if article is not None else None
                    match = YEAR.search(plain(date.find("Year")) or plain(date.find("MedlineDate"))) if date is not None else None
                    year = int(match[1]) if match and 1800 <= int(match[1]) <= 2100 else None
                    mesh = sorted({int(ui[1:]) for node in citation.iterfind("MeshHeadingList/MeshHeading/DescriptorName")
                                   if (ui := node.get("UI", "")).startswith("D") and ui[1:].isdigit()})
                    eligible = False
                    if year and article is not None:
                        abstract = " ".join((node.get("Label") + ": " if node.get("Label") else "") + plain(node)
                                            for node in article.iterfind("Abstract/AbstractText"))
                        eligible = (len(" ".join(abstract.split())) >= 80
                                    and not RETRACTED_TITLE.match(plain(article.find("ArticleTitle")))
                                    and not any(RETRACTED_TYPE.search(plain(node))
                                                for node in article.iterfind("PublicationTypeList/PublicationType"))
                                    and not any(node.get("RefType") in ("RetractionIn", "RetractionOf")
                                                for node in citation.iterfind("CommentsCorrectionsList/CommentsCorrections")))
                    yield int(pmid), year, eligible, mesh, False
            elif element.tag == "DeleteCitation":
                for node in element.iterfind("PMID"):
                    if (pmid := plain(node)).isdigit():
                        yield int(pmid), None, False, [], True
            element.clear()
            while element.getprevious() is not None:
                del element.getparent()[0]


def output_path(root, filename):
    return root / "batches" / filename.replace(".xml.gz", ".parquet")


def valid_batch(path):
    try:
        meta = pq.read_metadata(path)
        fields = meta.metadata or {}
        return (meta.num_rows > 0 and fields.get(b"source_file") == path.name.replace(".parquet", ".xml.gz").encode()
                and len(fields.get(b"source_sha256", b"")) == 64 and len(fields.get(b"source_md5", b"")) == 32
                and meta.schema.to_arrow_schema().remove_metadata().equals(SCHEMA))
    except FileNotFoundError:
        return False


def extract_native(command, path):
    text = subprocess.check_output([command, str(path)], text=True)
    for line in text.splitlines():
        pmid, year, eligible, deleted, mesh = line.split("\t")
        yield int(pmid), int(year) or None, eligible == "1", [int(m) for m in mesh.split(",")] if mesh else [], deleted == "1"


def project(root, filename, source, md5, parser):
    destination = output_path(root, filename)
    sha256 = digest(source)
    rows = list(extract_native(parser, source) if parser else extract(source))
    if not rows:
        raise ValueError(f"No article or deletion events in {filename}")
    schema = SCHEMA.with_metadata({b"source_file": filename.encode(),
                                   b"source_md5": md5.encode(), b"source_sha256": sha256.encode()})
    table = pa.Table.from_arrays([pa.array(values, type=field.type) for values, field in zip(zip(*rows), schema)], schema=schema)
    temporary = destination.with_suffix(".tmp")
    pq.write_table(table, temporary, compression="zstd")
    temporary.replace(destination)
    source.unlink()
    return filename, table.num_rows, destination.stat().st_size


def verified_download(filename, raw):
    try:
        return fetch_file(filename, raw)
    except (ValueError, RuntimeError) as error:
        message = str(error)
        if "Retry-After:" in message or not ("Checksum mismatch" in message or "Unable to download" in message):
            raise

    # Retry a truncated response as an unconditional GET. curl also verifies
    # transfer length, while the official MD5 remains the gate before parsing.
    print(json.dumps({"file": filename, "retry": "fresh verified transfer"}), flush=True)
    url = f"{BASE}/baseline/{filename}"
    curl = ["curl", "--fail", "--silent", "--show-error", "--max-time", "60",
            "--retry", "2", "--retry-all-errors", "--header", "Cache-Control: no-cache"]
    sidecar = subprocess.check_output([*curl, url + ".md5?download=1"], text=True)
    match = re.search(r"\b[0-9a-f]{32}\b", sidecar, re.I)
    if not match:
        raise ValueError(f"Missing official checksum for {filename}")
    md5 = match[0].lower()
    destination = raw / filename
    temporary = destination.with_suffix(".retry")
    try:
        subprocess.run([*curl, "--output", str(temporary), url + "?download=1"], check=True)
        if digest(temporary, "md5") != md5:
            raise ValueError(f"Repeated checksum mismatch for {filename}")
        temporary.replace(destination)
        destination.with_suffix(".gz.corrupt").unlink(missing_ok=True)
        return destination, md5
    finally:
        temporary.unlink(missing_ok=True)


def ingest(root, edition, target, workers, parser=None):
    root.mkdir(parents=True, exist_ok=True)
    (root / "batches").mkdir(exist_ok=True)
    with (root / "atlas.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        pinned = root / "baseline-manifest.json"
        if pinned.exists():
            manifest = json.loads(pinned.read_text())
            if manifest != baseline_manifest(manifest["files"], edition):
                raise ValueError("Invalid pinned baseline manifest")
        else:
            manifest = baseline_manifest(listing("baseline"), edition)
            atomic_json(pinned, manifest)
        if not 1 <= target <= manifest["expectedBatches"]:
            raise ValueError("Target outside the official baseline")
        filenames = manifest["files"][:target]
        missing = [name for name in filenames if not valid_batch(output_path(root, name))]
        print(json.dumps({"target": target, "expected": manifest["expectedBatches"],
                          "existing": target - len(missing)}), flush=True)
        start = time.monotonic()
        with ThreadPoolExecutor(max_workers=workers) as downloads, ProcessPoolExecutor(max_workers=workers, mp_context=get_context("spawn")) as parsers:
            jobs = {}
            failures = []
            queue = iter(missing)

            def enqueue():
                name = next(queue, None)
                if name is None:
                    return
                if shutil.disk_usage(root).free < 3 * 1024**3:
                    raise RuntimeError("Under 3 GiB free, leaving a resumable checkpoint")
                jobs[downloads.submit(verified_download, name, root / "raw")] = (name, False)

            for _ in range(2 * workers):
                enqueue()
            while jobs:
                finished, _ = wait(jobs, return_when=FIRST_COMPLETED)
                for future in finished:
                    name, projected = jobs.pop(future)
                    try:
                        result = future.result()
                    except (ValueError, RuntimeError, subprocess.CalledProcessError) as error:
                        if "Retry-After:" in str(error):
                            raise
                        failures.append(name)
                        print(json.dumps({"file": name, "error": str(error)}), flush=True)
                        enqueue()
                        continue
                    if projected:
                        print(json.dumps((*result, round(time.monotonic() - start, 1))), flush=True)
                        enqueue()
                    else:
                        source, md5 = result
                        staged = parsers.submit(project, root, name, source, md5, parser)
                        jobs[staged] = (name, True)
            if failures:
                raise RuntimeError(f"Missing verified batches: {', '.join(sorted(failures))}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--edition", type=int, required=True)
    parser.add_argument("--target-batches", type=int, required=True)
    parser.add_argument("--workers", type=int, choices=range(1, 5), default=4)
    parser.add_argument("--native-parser", type=Path, help="Path to compiled compact_xml")
    args = parser.parse_args()
    ingest(args.root.resolve(), args.edition, args.target_batches, args.workers,
           str(args.native_parser.resolve()) if args.native_parser else None)
