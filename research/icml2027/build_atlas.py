"""Compile the authored PDFs and anonymous paper, and prepare an Overleaf source bundle."""

import subprocess
import tempfile
import zipfile
from pathlib import Path

root = Path(__file__).resolve().parent
files = """main_en.tex main_pt.tex main_review.tex paper.tex preamble.tex opening.tex summary.tex
methods.tex flow.tex examples.tex exchange.tex findings.tex precision.tex specificity.tex coverage.tex
agents_atlas.tex interpretation.tex discussion.tex conclusion.tex supplement.tex pilot.tex
tmain.tex tcap.tex tperiod.tex tagents.tex tswap.tex references.bib icml2027.bst icml2027.sty
algorithm.sty algorithmic.sty figures/atlas-pt.pdf figures/atlas-en.pdf OVERLEAF.md""".split()
with tempfile.TemporaryDirectory() as tmp:
    for item in files:
        out = Path(tmp, item)
        out.parent.mkdir(exist_ok=True)
        out.write_bytes((root / item).read_bytes())
    for suffix, name in [
        ("en", "manuscript"),
        ("pt", "manuscript_pt"),
        ("review", "manuscript_review"),
    ]:
        base = "main_" + suffix
        subprocess.run(
            [
                "latexmk",
                "-pdf",
                "-interaction=nonstopmode",
                "-halt-on-error",
                base + ".tex",
            ],
            check=True,
            cwd=tmp,
        )
        log = (Path(tmp) / (base + ".log")).read_text(errors="replace")
        for issue in [
            "Overfull",
            "undefined references",
            "undefined citations",
            "AUTHORERR",
            "Label(s) may have changed",
        ]:
            if issue in log:
                for line in log.splitlines():
                    if issue in line:
                        print(line)
                raise ValueError(f"{base}: {issue}")
        (root / (name + ".pdf")).write_bytes((Path(tmp) / (base + ".pdf")).read_bytes())
with zipfile.ZipFile(root / "overleaf.zip", "w", compression=zipfile.ZIP_DEFLATED) as z:
    for file in files:
        z.write(root / file, file)
    z.writestr("main.tex", r"\input{main_en}" + "\n")
