"""Build the indicator and strategy .pine files from the shared template.

Lines between `//#if INDICATOR` / `//#if STRATEGY` and `//#endif` are kept only in
the matching target. Everything else (all signal, risk and trade logic) is shared,
so both scripts are guaranteed to run identical confirmed-signal code.
"""
import pathlib

ROOT = pathlib.Path(__file__).parent
SRC = ROOT / "src" / "fibo_vol_pro.pine.tpl"
TARGETS = {"INDICATOR": ROOT / "FiboVolPro_K_Indicator.pine", "STRATEGY": ROOT / "FiboVolPro_K_Strategy.pine"}


def render(target: str) -> str:
    out, keep = [], True
    for line in SRC.read_text().splitlines():
        tag = line.strip()
        if tag.startswith("//#if "):
            keep = tag.split()[1] == target
            continue
        if tag == "//#endif":
            keep = True
            continue
        if keep:
            out.append(line)
    return "\n".join(out).replace("BUILD FILE: generated", "Generated") + "\n"


if __name__ == "__main__":
    for t, path in TARGETS.items():
        path.write_text(render(t))
        print("wrote", path.name, len(path.read_text().splitlines()), "lines")
