"""Deterministically typeset tables and draw vector charts from scored runs."""

import csv
from pathlib import Path

import matplotlib as mpl

mpl.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import PercentFormatter

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "results/atlas"
FIG = HERE / "figures"
FIG.mkdir(exist_ok=True)


def read(name):
    with (OUT / (name + ".csv")).open() as f:
        return list(csv.DictReader(f))


def summarize(data, key):
    rows = [r for r in data if r["policy"] == key and int(r["year"]) < 2010]
    assert len(rows) == 5
    return {
        k: sum(int(r[k]) for r in rows)
        for k in rows[0]
        if k not in ("year", "policy", "meanCos", "medianFrequency")
    }


periods = read("periods")
methods = ["random", "lex", "emb", "freq", "ra", "graph", "fe", "ge"]
short = {
    "emb": "E",
    "freq": "F",
    "ra": "RA",
    "graph": "G",
    "fe": "F+E",
    "ge": "G+E",
    "lex": "TF–IDF",
    "random": "R",
}
colors = [
    "#858E98",
    "#776B86",
    "#905787",
    "#AA520E",
    "#3F6598",
    "#00766B",
    "#9B7334",
    "#155371",
]
palette = dict(zip(methods, colors))
mpl.rcParams.update(
    {
        "font.size": 9,
        "pdf.fonttype": 42,
        "font.family": "DejaVu Sans",
        "axes.spines.top": False,
        "axes.spines.right": False,
        "axes.edgecolor": "#BCC7CF",
        "text.color": "#17354b",
        "axes.labelcolor": "#17354b",
        "xtick.color": "#334A5A",
        "ytick.color": "#334A5A",
        "axes.axisbelow": True,
        "axes.grid": True,
        "grid.linewidth": 0.5,
        "grid.color": "#DFE6EA",
        "xtick.major.size": 0,
        "ytick.major.size": 0,
    }
)


def row(*items):
    return " & ".join(map(str, items)) + r" \\" + "\n"


def pct(v, den=51200):
    return f"{100 * v / den:.1f}"


def save(name, s):
    (HERE / (name + ".tex")).write_text(s)


def overview():
    for pt in [False, True]:
        lang = "pt" if pt else "en"
        label = lambda a, b: a if pt else b
        fig, ax = plt.subplots(
            1, 2, figsize=(6.75, 2.42), layout="constrained", width_ratios=[1, 1.1]
        )
        for k, m in [
            ("graph", "o"),
            ("ra", "D"),
            ("freq", "s"),
            ("emb", "^"),
            ("ge", "v"),
        ]:
            rows = [r for r in periods if r["policy"] == k and int(r["year"]) < 2010]
            ax[0].plot(
                [int(r["year"]) for r in rows],
                [100 * int(r["hits"]) / 10240 for r in rows],
                marker=m,
                label=short[k],
                color=palette[k],
                lw=1.5,
                ms=4,
            )
        ax[0].set_xticks(range(1960, 2010, 10))
        ax[0].yaxis.set_major_formatter(PercentFormatter(100, 0))
        ax[0].set_ylim(0, 72)
        ax[0].set_xlabel(label("Década de origem", "Source decade"))
        ax[0].legend(
            ncol=5,
            frameon=False,
            loc="lower center",
            fontsize=8,
            handletextpad=0.25,
            columnspacing=0.6,
            handlelength=1.3,
            borderpad=0.05,
        )
        ax[0].set_title(
            label("a   Precisão nas dez vagas", "a   Precision in ten slots"),
            loc="left",
            fontsize=10,
            fontweight="bold",
        )
        for k in methods[2:]:
            raw, cap = [summarize(periods, t) for t in (k, k + "10")]
            xy = lambda r: (r["distinctHits"] / 5, 100 * r["hits"] / 51200)
            x, y = xy(raw)
            X, Y = xy(cap)
            color = palette[k]
            ax[1].plot([x, X], [y, Y], lw=1.3, color=color)
            ax[1].scatter(
                [X],
                [Y],
                s=23,
                edgecolor=color,
                facecolor="white",
                zorder=3,
                linewidth=1.2,
            )
            ax[1].scatter([x], [y], s=22, color=color, zorder=4)
            offset = {
                "freq": (4, 4),
                "emb": (-16, -2),
                "graph": (-5, 6),
                "ge": (-8, 6),
                "ra": (-16, 3),
                "fe": (3, 4),
            }[k]
            ax[1].annotate(
                short[k],
                (x, y),
                xytext=offset,
                textcoords="offset points",
                color=color,
                fontsize=8,
                fontweight="bold",
            )
        ax[1].set_ylim(10, 64)
        ax[1].set_xlim(left=0)
        ax[1].xaxis.set_major_locator(mpl.ticker.MultipleLocator(600))
        ax[1].yaxis.set_major_formatter(PercentFormatter(100, 0))
        ax[1].set_xlabel(
            label("Destinos distintos com acerto", "Distinct targets with a hit")
        )
        ax[1].set_title(
            label("b   Precisão e variedade", "b   Precision and breadth"),
            loc="left",
            fontsize=10,
            fontweight="bold",
        )
        fig.savefig(FIG / f"atlas-{lang}.pdf", metadata={"CreationDate": None})
        plt.close(fig)


def tables():
    main = cap = period = swaps = agents = ""
    for k in methods:
        d = summarize(periods, k)
        label = short[k].replace("–", "--")
        main += row(
            label,
            pct(d["hits1"], 5120),
            pct(d["hits5"], 25600),
            pct(d["hits"]),
            pct(d["repeatHits"]),
            pct(d["covered"], 5120),
        )
        if k in methods[2:]:
            c = summarize(periods, k + "10")
            cap += row(
                label,
                pct(d["hits"]),
                pct(c["hits"]),
                round(d["distinctHits"] / 5),
                round(c["distinctHits"] / 5),
            )
    for y in range(1960, 2020, 10):
        sub = {r["policy"]: r for r in periods if int(r["year"]) == y}
        period += row(
            y,
            sub["graph"]["candidates"],
            sub["graph"]["positives"],
            *[pct(int(sub[k]["hits"]), 10240) for k in methods],
        )
    save("tmain", main)
    save("tcap", cap)
    save("tperiod", period)
    if (OUT / "swaps.csv").exists():
        for k in methods[2:]:
            s = summarize(read("swaps"), k)
            n = 2 * s["pairs"]
            v = [pct(s[t], n) if n else "--" for t in ["original", "swapped"]]
            swaps += row(
                short[k],
                pct(s["slots"]),
                *v,
                pct(s["original"] - s["swapped"], n) if n else "--",
            )
        save("tswap", swaps)
    if (OUT / "agents.csv").exists():
        data = read("agents")
        for model in ["smol", "qwen"]:
            for k, label in zip(
                ["names", "embedding", "graph", "both"],
                [r"\Lx{Nomes}{Names}", "E", "G", "G+E"],
            ):
                a, b = [r for r in data if r["model"] == model and r["arm"] == k]
                agents += row(
                    "Smol" if model == "smol" else "Qwen",
                    label,
                    a["hits"],
                    b["hits"],
                    b["consistent"],
                    b["wins"] + "/" + b["losses"],
                )
        save("tagents", agents)


if __name__ == "__main__":
    tables()
    overview()
