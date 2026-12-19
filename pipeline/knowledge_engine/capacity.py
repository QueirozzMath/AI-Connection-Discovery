"""Read-only storage planning from a sealed catalog and an audited reference.

Estimates deliberately retain existing indexes. They are planning scenarios, not
upper bounds on future PubMed text/metadata size. The per-batch and index guards
remain authoritative during execution.
"""
from __future__ import annotations
import argparse
import json
import math
from pathlib import Path

from .scale import GIB, disk_snapshot
from .store import connect, metadata


def estimate(catalog, disk, reference, target, *, budget=40., reserve=15.,
             temp=4., growth_factor=2., index_factor=1.5):
    if (type(target) is not int or target < 1 or
            not all(math.isfinite(x) and x > 0 for x in
                    (budget, reserve, temp, growth_factor, index_factor)) or
            reserve < 2 or growth_factor < 1 or index_factor < 1):
        raise ValueError("Invalid target or storage assumptions")
    if not reference.get("gatePassed") or not reference["index"].get("exactPmidPopulationVerified"):
        raise ValueError("Reference must be an approved sealed-index audit")
    n = catalog["records"]
    ref = reference["catalog"]
    refdisk = reference["disk"]
    docs = reference["index"]["documents"]
    if not n or ref["records"] <= 0 or docs <= 0:
        raise ValueError("No measured corpus")
    if catalog["revision"] != ref["revision"] or n != ref["records"]:
        raise ValueError("Audit revision does not match this catalog; run scale_gate again")
    additional_records = max(0, target - n)
    # Retain all current files including existing index. Estimate new index from
    # all current eligible docs plus every additional record (worst-case eligibility).
    data_rate = (refdisk["duckdbBytes"] + refdisk["parquetBytes"]) / n
    index_rate = refdisk["indexBytes"] / docs
    data_add = math.ceil(additional_records * data_rate * growth_factor)
    rebuilt_index = math.ceil((docs + additional_records) * index_rate * index_factor) if additional_records else 0
    temporary = math.ceil(temp * GIB) if additional_records else 0
    required = data_add + rebuilt_index + temporary
    planned_root = disk["rootBytes"] + required
    minimum_free = required + math.ceil(reserve * GIB)
    fits = planned_root <= budget * GIB and minimum_free <= disk["freeBytes"]
    return {
        "schemaVersion": 1, "revision": catalog["revision"], "records": n,
        "eligibleDocuments": docs, "targetRecords": target, "recordsRemaining": additional_records,
        "assumptions": {"newDataGrowthFactor": growth_factor, "indexGrowthFactor": index_factor,
                        "futureEligibilityFraction": 1, "existingIndexRetained": True,
                        "tempGiB": temp, "reserveGiB": reserve, "budgetGiB": budget},
        "observed": {"rootBytes": disk["rootBytes"], "freeBytes": disk["freeBytes"],
                     "catalogAndParquetBytesPerRecord": round(data_rate, 2),
                     "indexBytesPerEligibleDocument": round(index_rate, 2)},
        "estimated": {"addedDataBytes": data_add, "newIndexBytes": rebuilt_index,
                      "temporaryBytes": temporary, "peakRootBytes": planned_root,
                      "requiredFreeBytes": minimum_free,
                      "additionalFreeBytesNeeded": max(0, minimum_free - disk["freeBytes"]),
                      "budgetBytesNeeded": max(0, planned_root - math.floor(budget * GIB))},
        "estimatedFits": fits,
        "note": "Planning scenario, not guaranteed peak or authorization. Future abstract lengths and MeSH counts may differ. Runtime disk guards remain mandatory."
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root", type=Path, required=True)
    p.add_argument("--audit", type=Path, required=True)
    p.add_argument("--target-records", type=int, required=True)
    p.add_argument("--disk-budget-gib", type=float, default=40.)
    p.add_argument("--reserve-gib", type=float, default=15.)
    p.add_argument("--temp-gib", type=float, default=4.)
    p.add_argument("--growth-factor", type=float, default=2.)
    p.add_argument("--index-factor", type=float, default=1.5)
    p.add_argument("--out", type=Path)
    p.add_argument("--strict", action="store_true")
    a = p.parse_args()
    with connect(a.root, readonly=True) as db:
        cat = metadata(db)
    report = estimate(cat, disk_snapshot(a.root), json.loads(a.audit.read_text()),
                      a.target_records, budget=a.disk_budget_gib, reserve=a.reserve_gib,
                      temp=a.temp_gib, growth_factor=a.growth_factor, index_factor=a.index_factor)
    raw = json.dumps(report, indent=2, ensure_ascii=False) + "\n"
    if a.out:
        a.out.write_text(raw)
    print(raw, end="")
    if a.strict and not report["estimatedFits"]:
        raise SystemExit(3)


if __name__ == "__main__":
    main()
