"""Single-writer PubMed lake. Immutable Parquet events + transactional current tables.

A corpus is deliberately one NLM edition. No inferred completeness from record count.
All historical aggregates use the current record's publication year; not historical indexing.
"""
from __future__ import annotations
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
import xml.etree.ElementTree as ET

import duckdb
import pyarrow as pa
import pyarrow.parquet as pq

NAME = re.compile(r"pubmed(\d{2})n(\d+)\.xml\.gz$")
SCHEMA_VERSION = "1"
MESH = pa.struct([("id", pa.string()), ("label", pa.string()), ("major", pa.bool_())])
EVENT_SCHEMA = pa.schema([
    ("pmid", pa.int64()), ("ordinal", pa.int64()), ("op", pa.string()),
    ("year", pa.int32()), ("title", pa.string()), ("abstract", pa.string()),
    ("journal", pa.string()), ("doi", pa.string()), ("authors", pa.list_(pa.string())),
    ("publication_types", pa.list_(pa.string())), ("date_completed", pa.string()),
    ("date_revised", pa.string()), ("eligible", pa.bool_()), ("mesh", pa.list_(MESH)),
])
DDL = """
CREATE TABLE IF NOT EXISTS imports(edition INTEGER, batch INTEGER, kind VARCHAR,
 source_sha256 VARCHAR, source_md5 VARCHAR, events BIGINT, parquet_sha256 VARCHAR, PRIMARY KEY(edition,batch));
CREATE TABLE IF NOT EXISTS articles(pmid BIGINT, year INTEGER, title VARCHAR, abstract VARCHAR,
 journal VARCHAR, doi VARCHAR, authors VARCHAR[], publication_types VARCHAR[],
 date_completed VARCHAR, date_revised VARCHAR, eligible BOOLEAN);
CREATE TABLE IF NOT EXISTS article_mesh(pmid BIGINT, year INTEGER, mesh_id VARCHAR, label VARCHAR, major BOOLEAN, eligible BOOLEAN);
CREATE TABLE IF NOT EXISTS node_year(year INTEGER, mesh_id VARCHAR, weight BIGINT, evidence BIGINT);
CREATE TABLE IF NOT EXISTS pair_year(year INTEGER, a VARCHAR, b VARCHAR, weight BIGINT, evidence BIGINT);
CREATE TABLE IF NOT EXISTS settings(key VARCHAR PRIMARY KEY, value VARCHAR);
"""
FIELDS = "pmid,year,title,abstract,journal,doi,authors,publication_types,date_completed,date_revised,eligible"


def connect(root: Path, readonly=False):
    root = root.resolve()
    if not readonly:
        root.mkdir(parents=True, exist_ok=True)
    temp = root / "temp"
    temp.mkdir(exist_ok=True)
    config = {
        "threads": os.getenv("SKE_THREADS", "2"),
        "memory_limit": os.getenv("SKE_MEMORY", "2GB"),
        "max_temp_directory_size": os.getenv("SKE_TEMP_LIMIT", "15GB"),
        "temp_directory": str(temp),
        "preserve_insertion_order": "false",
    }
    db = duckdb.connect(str(root / "catalog.duckdb"), read_only=readonly, config=config)
    if not readonly:
        db.execute(DDL)
        version = db.execute("SELECT value FROM settings WHERE key='schema_version'").fetchone()
        if version and version[0] != SCHEMA_VERSION:
            db.close()
            raise ValueError("Incompatible catalog schema")
        db.execute("INSERT INTO settings VALUES ('schema_version',?) ON CONFLICT DO NOTHING", [SCHEMA_VERSION])
    return db


def digest(path, algorithm="sha256"):
    h = hashlib.new(algorithm)
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def norm(x):
    return " ".join(x.split())


def txt(node, path):
    n = node.find(path)
    return norm("".join(n.itertext())) if n is not None else ""


def date_field(c, tag):
    n = c.find(tag)
    if n is None:
        return None
    y,m,d = (txt(n, x) for x in ("Year","Month","Day"))
    return f"{y}-{m.zfill(2)}-{d.zfill(2)}" if y.isdigit() and m.isdigit() and d.isdigit() else None


def article_event(article):
    c = article.find("MedlineCitation")
    if c is None or not txt(c, "PMID").isdigit():
        return None
    pmid = int(txt(c,"PMID"))
    date = txt(c,"Article/Journal/JournalIssue/PubDate/Year") or txt(c,"Article/Journal/JournalIssue/PubDate/MedlineDate")
    y = re.search(r"\b(\d{4})\b", date)
    year = int(y[1]) if y and 1800 <= int(y[1]) <= 2100 else None
    title = txt(c,"Article/ArticleTitle")
    abstract = "\n".join((n.get("Label") + ": " if n.get("Label") else "") + norm("".join(n.itertext()))
                         for n in c.findall("Article/Abstract/AbstractText"))
    types = [norm("".join(n.itertext())) for n in c.findall("Article/PublicationTypeList/PublicationType")]
    # A linked retraction notice is also a reason to withhold the original record.
    retracted = any(re.search(r"retract|withdrawn publication", t, re.I) for t in types) or bool(re.match(r"retract(ed|ion)", title, re.I)) or any(
        n.get("RefType") in ("RetractionIn", "RetractionOf") for n in c.findall("CommentsCorrectionsList/CommentsCorrections"))
    mesh = {}
    for n in c.findall("MeshHeadingList/MeshHeading/DescriptorName"):
        mid = n.get("UI","")
        if not re.fullmatch(r"D\d+",mid):
            continue
        prior = mesh.get(mid, {})
        mesh[mid] = {"id":mid,"label":norm("".join(n.itertext())),
                     "major": bool(prior.get("major") or n.get("MajorTopicYN") == "Y")}
    return {"pmid":pmid,"op":"upsert","year":year,"title":title,"abstract":abstract,
            "journal":txt(c,"Article/Journal/Title"),
            "doi":next((norm(n.text) for n in article.findall("PubmedData/ArticleIdList/ArticleId") if n.get("IdType")=="doi" and n.text),None),
            "authors":[txt(a,"CollectiveName") or norm(txt(a,"ForeName")+" "+txt(a,"LastName")) for a in c.findall("Article/AuthorList/Author")],
            "publication_types":types,"date_completed":date_field(c,"DateCompleted"),"date_revised":date_field(c,"DateRevised"),
            "eligible":bool(year and len(norm(abstract))>=80 and not retracted),"mesh":list(mesh.values())}


def events(source):
    with gzip.open(source,"rb") as f:
        ctx = ET.iterparse(f, events=("start","end"))
        _, root = next(ctx)
        ordinal = 0
        for event, n in ctx:
            if event != "end": continue
            if n.tag == "PubmedArticle":
                row = article_event(n)
                if row:
                    yield dict(row, ordinal=ordinal)
                    ordinal += 1
                root.clear()
            elif n.tag == "DeleteCitation":
                for p in n.findall("PMID"):
                    if p.text and p.text.strip().isdigit():
                        yield {"pmid":int(p.text),"op":"delete","ordinal":ordinal}
                        ordinal += 1
                root.clear()
            elif n.tag == "PubmedBookArticle":
                # Book records are out of scope, explicitly not claimed as complete PubMed.
                root.clear()


def identity(source):
    match = NAME.fullmatch(source.name)
    if not match: raise ValueError("Expected official numbered PubMed XML.gz filename")
    return tuple(map(int,match.groups()))


def convert(source, root, expected_md5, batch_rows=2048):
    edition,batch = identity(source)
    if not re.fullmatch(r"[0-9a-f]{32}", expected_md5) or digest(source,"md5") != expected_md5:
        raise ValueError("Source failed official MD5 verification")
    sha = digest(source)
    folder = root / "events" / f"edition={edition}"
    folder.mkdir(parents=True,exist_ok=True)
    target = folder / f"batch={batch:05}.parquet"
    schema = EVENT_SCHEMA.with_metadata({b"source_sha256":sha.encode(),b"source_md5":expected_md5.encode(),
                                        b"schema_version":SCHEMA_VERSION.encode()})
    if target.exists():
        meta = pq.read_metadata(target)
        existing = meta.schema.to_arrow_schema().metadata
        if existing != schema.metadata:
            raise ValueError("Immutable Parquet batch conflicts with source")
        return target,sha,meta.num_rows
    fd, name = tempfile.mkstemp(dir=folder,suffix=".tmp")
    os.close(fd)
    temp = Path(name)
    count=0
    try:
        with pq.ParquetWriter(temp,schema,compression="zstd",compression_level=3) as writer:
            rows=[]
            for row in events(source):
                rows.append(row)
                count+=1
                if len(rows)>=batch_rows:
                    writer.write_table(pa.Table.from_pylist(rows,schema=schema))
                    rows.clear()
            if rows: writer.write_table(pa.Table.from_pylist(rows,schema=schema))
        if pq.read_metadata(temp).num_rows != count: raise ValueError("Parquet row count mismatch")
        temp.replace(target)
    finally:
        temp.unlink(missing_ok=True)
    return target,sha,count


def apply_batch(db, parquet, edition, batch, kind, sha, md5, count, allow_gaps=False):
    psha=digest(parquet)
    old=db.execute("SELECT source_sha256,source_md5,parquet_sha256,kind FROM imports WHERE edition=? AND batch=?",[edition,batch]).fetchone()
    if old:
        if old!=(sha,md5,psha,kind): raise ValueError("Imported batch identity changed")
        return "skipped"
    editions=db.execute("SELECT DISTINCT edition FROM imports").fetchall()
    if editions and editions!=[(edition,)]: raise ValueError("Use a new root for a new annual baseline")
    last=db.execute("SELECT max(batch) FROM imports").fetchone()[0]
    if last is not None and batch<=last: raise ValueError("Out-of-order batch; build a fresh corpus")
    if kind not in ("baseline","update"): raise ValueError("Invalid batch kind")
    if kind=="update":
        if not editions or not metadata(db)["baselineComplete"]:
            raise ValueError("Complete baseline before updates")
        if allow_gaps: raise ValueError("Daily update sequence cannot contain gaps")
    elif db.execute("SELECT 1 FROM imports WHERE kind='update' LIMIT 1").fetchone():
        raise ValueError("Baseline cannot follow daily updates")
    if batch!=(last or 0)+1 and not allow_gaps:
        raise ValueError("Gap in batch sequence; use --allow-gaps only for a partial pilot")
    # Missing historical files cannot be fixed later in this ordered catalog.
    db.execute("BEGIN TRANSACTION")
    try:
        for table in ("changes","post_delta","nd","pd"):
            db.execute(f"DROP TABLE IF EXISTS {table}")
        db.execute("""CREATE TEMP TABLE changes AS SELECT * EXCLUDE(rn) FROM
            (SELECT *,row_number() OVER(PARTITION BY pmid ORDER BY ordinal DESC) rn FROM read_parquet(?))
            WHERE rn=1""",[str(parquet)])
        # A numbered baseline is often PMID-ordered, but do not assume this.
        # Prove disjointness from current PMID bounds AND upsert-only contents.
        # On overlap, deletion or an update, retain the exact signed-delta path.
        prior_max=db.execute("SELECT max(pmid) FROM articles").fetchone()[0] if kind=="baseline" else None
        lo,non_upserts=db.execute("SELECT min(pmid),count(*) FILTER(WHERE op<>'upsert' OR op IS NULL) FROM changes").fetchone()
        append_only=kind=="baseline" and lo is not None and non_upserts==0 and (prior_max is None or lo>prior_max)
        additions="""SELECT c.pmid,c.year,m.id AS mesh_id,m.label,m.major,c.eligible,1::BIGINT AS sign
            FROM changes c, UNNEST(c.mesh) AS t(m) WHERE c.op='upsert'"""
        db.execute("CREATE TEMP TABLE post_delta AS "+(
            additions if append_only else
            "SELECT m.*, -1::BIGINT AS sign FROM article_mesh m JOIN changes c USING(pmid) UNION ALL "+additions))
        db.execute("""CREATE TEMP TABLE nd AS SELECT year,mesh_id,sum(sign)::BIGINT weight,
            sum(CASE WHEN eligible THEN sign ELSE 0 END)::BIGINT evidence
            FROM post_delta WHERE year IS NOT NULL GROUP BY year,mesh_id""")
        db.execute("""CREATE TEMP TABLE pd AS SELECT x.year,x.mesh_id a,y.mesh_id b,
            sum(x.sign)::BIGINT weight,sum(CASE WHEN x.eligible THEN x.sign ELSE 0 END)::BIGINT evidence
            FROM post_delta x JOIN post_delta y ON x.pmid=y.pmid AND x.sign=y.sign AND x.mesh_id<y.mesh_id
            WHERE x.year IS NOT NULL GROUP BY x.year,x.mesh_id,y.mesh_id""")
        for table,delta,keys in (("node_year","nd",["year","mesh_id"]),("pair_year","pd",["year","a","b"])):
            cond=" AND ".join(f"t.{k}=d.{k}" for k in keys)
            klist=",".join(keys)
            db.execute(f"""MERGE INTO {table} t USING {delta} d ON {cond}
                WHEN MATCHED THEN UPDATE SET weight=t.weight+d.weight,evidence=t.evidence+d.evidence
                WHEN NOT MATCHED THEN INSERT ({klist},weight,evidence) VALUES ({",".join("d."+k for k in keys)},d.weight,d.evidence)""")
            if not append_only:
                db.execute(f"DELETE FROM {table} WHERE weight=0 AND evidence=0")
                if db.execute(f"SELECT 1 FROM {table} WHERE weight<0 OR evidence<0 OR evidence>weight LIMIT 1").fetchone():
                    raise ValueError("Invalid aggregate")
            # Positive-only append cannot invalidate an already valid aggregate.
        if not append_only:
            db.execute("DELETE FROM article_mesh WHERE pmid IN (SELECT pmid FROM changes)")
            db.execute("DELETE FROM articles WHERE pmid IN (SELECT pmid FROM changes)")
        db.execute(f"INSERT INTO articles SELECT {FIELDS} FROM changes WHERE op='upsert'")
        db.execute("INSERT INTO article_mesh SELECT pmid,year,mesh_id,label,major,eligible FROM post_delta WHERE sign=1")
        db.execute("INSERT INTO imports VALUES (?,?,?,?,?,?,?)",[edition,batch,kind,sha,md5,count,psha])
        db.execute("COMMIT")
    except BaseException:
        db.execute("ROLLBACK")
        raise
    return "imported"


def revision(db):
    rows=db.execute("SELECT edition,batch,kind,source_sha256 FROM imports ORDER BY edition,batch").fetchall()
    return hashlib.sha256(json.dumps(rows,separators=(",",":")).encode()).hexdigest()


def metadata(db):
    start,end,count,dated,eligible=db.execute("SELECT min(year),max(year),count(*),count(year),count(*) FILTER(WHERE eligible) FROM articles").fetchone()
    if not count or start is None: raise ValueError("No dated articles imported")
    files=db.execute("SELECT edition,batch,kind FROM imports ORDER BY batch").fetchall()
    edition=files[0][0]
    batches=[r[1] for r in files if r[2]=="baseline"]
    expected=db.execute("SELECT value FROM settings WHERE key='baseline_expected'").fetchone()
    full=bool(expected and batches==list(range(1,int(expected[0])+1)))
    # Even a full baseline excludes books and may not include the latest updates.
    return {"start":start,"end":end,"articles":dated,"records":count,"evidenceArticles":eligible,
            "revision":revision(db),"source":f"PubMed XML {2000+edition} — {'baseline completa (sem livros)' if full else 'recorte parcial'}",
            "edition":2000+edition,"baselineComplete":full,"baselineBatches":len(batches),
            "expectedBaselineBatches":int(expected[0]) if expected else None,"updateBatches":len(files)-len(batches),
            "lastBatch":files[-1][1],"temporalBasis":"current-record-publication-year","schemaVersion":SCHEMA_VERSION}
