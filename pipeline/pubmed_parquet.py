"""Write one restartable ZSTD Parquet partition per numbered PubMed XML batch."""
import argparse
import gzip
import json
import re
import tempfile
from pathlib import Path

import duckdb

from pubmed_bulk import checksum, iter_events


def convert(db, source, directory):
    match = re.fullmatch(r"pubmed(\d{2})n(\d+)\.xml\.gz", source.name)
    if not match:
        raise ValueError("Expected official numbered PubMed XML.gz filename")
    year, seq = map(int, match.groups())
    partition = directory / f"{source.name[:-7]}.parquet"
    digest = checksum(source)
    if partition.exists():
        hashes = db.execute("SELECT DISTINCT source_hash FROM read_parquet(?)", [str(partition)]).fetchall()
        if hashes == [(digest,)]:
            return
    with tempfile.TemporaryDirectory(dir=directory) as work:
        events = Path(work) / "events.jsonl.gz"
        with gzip.open(events, "wt", encoding="utf-8") as out:
            for ordinal, rec in enumerate(iter_events(source)):
                out.write(json.dumps(dict(rec, ordinal=ordinal))+"\n")
        result = Path(work) / "partition.parquet"
        db.execute("""COPY (SELECT *, ?::INTEGER AS edition, ?::INTEGER AS batch,
            ?::VARCHAR AS source_hash FROM read_json(?, columns={
            op:'VARCHAR', pmid:'VARCHAR', year:'INTEGER', title:'VARCHAR', ordinal:'INTEGER',
            mesh:'STRUCT(id VARCHAR,label VARCHAR,major BOOLEAN)[]'}))
            TO ? (FORMAT PARQUET, COMPRESSION ZSTD)""", [year,seq,digest,str(events),str(result)])
        result.replace(partition)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("files", nargs="+", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    editions={p.name.split("n",1)[0] for p in [*args.files,*args.output.glob("*.parquet")]}
    if len(editions)!=1:
        parser.error("Keep each annual baseline and its updates in a separate directory")
    with duckdb.connect(config={"threads":"2","memory_limit":"1GB"}) as db:
        for source in sorted(args.files):
            convert(db, source, args.output)


if __name__=="__main__":
    main()
