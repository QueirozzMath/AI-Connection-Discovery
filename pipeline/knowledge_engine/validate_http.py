"""Check the live read-only API against the audit's corpus, without printing article text."""
import argparse
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.request


def smoke(root, audit, port):
    token = secrets.token_urlsafe(32)
    url = f"http://127.0.0.1:{port}"
    # A random local-only token prevents accidental use of real service credentials.
    with subprocess.Popen(
        [sys.executable, "-m", "pipeline.knowledge_engine.api", "--root", str(root), "--port", str(port)],
        env=dict(os.environ, MAP_API_TOKEN=token), stdout=subprocess.DEVNULL,
    ) as process:
        def request(path, data=None, auth=True):
            headers = {"Content-Type": "application/json"}
            if auth:
                headers["Authorization"] = "Bearer " + token
            req = urllib.request.Request(url + path, None if data is None else json.dumps(data).encode(), headers)
            try:
                with urllib.request.urlopen(req, timeout=45) as response:
                    return response.status, json.load(response)
            except urllib.error.HTTPError as error:
                return error.code, json.load(error)

        try:
            for _ in range(100):
                if process.poll() is not None:
                    raise RuntimeError("API exited before startup")
                try:
                    status, catalog = request("/metadata")
                    break
                except urllib.error.URLError:
                    time.sleep(.2)
            else:
                raise RuntimeError("API startup timed out")
            assert status == 200 and catalog["revision"] == audit["catalog"]["revision"]
            results = {"metadata": status, "unauthorized": request("/metadata", auth=False)[0]}
            assert results["unauthorized"] == 401
            period = {"start": catalog["start"], "end": catalog["end"]}
            status, graph = request("/graph", {**period, "limit": 10})
            assert status == 200 and graph["nodes"]
            results["graph"] = status
            mid = graph["nodes"][0]["id"]
            for name, data in (("articles", {**period, "meshIds": [mid]}),
                               ("neighbors", {**period, "meshId": mid}), ("overview", period)):
                status, response = request("/" + name, data)
                assert status == 200 and response["items"]
                results[name] = status
            if audit["apiSmoke"]["evidence"]:
                ids = audit["apiSmoke"]["evidence"]["ids"]
                status, response = request("/evidence", {"terms": ids, "cutoff": catalog["end"], "kind": "pair", "limit": 1})
                assert status == 200 and len(response["papers"]) == 1
                results["evidence"] = status
                status, _ = request("/bridges", {"a": ids[0], "c": ids[1], "cutoff": catalog["end"], "limit": 2})
                assert status == 200
                results["bridges"] = status
            results["invalidQuery"] = request("/graph", {"start": 2100, "end": 1800})[0]
            assert results["invalidQuery"] == 400
            return results
        finally:
            process.terminate()
            process.wait(timeout=10)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--audit", type=Path, required=True)
    parser.add_argument("--port", type=int, default=8091)
    args = parser.parse_args()
    audit = json.loads(args.audit.read_text())
    result = smoke(args.root, audit, args.port)
    audit["httpSmoke"] = result
    args.audit.write_text(json.dumps(audit, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps(result))

if __name__ == "__main__":
    main()
