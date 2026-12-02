"""Download Binance USDT-M futures 1m klines from data.binance.vision (public bulk archive).

Keeps the genuine exchange-reported taker-buy (aggressor) volume column so the
estimated volume delta used in Pine can be compared against real order flow.

usage: python fetch_data.py OUT_DIR SYMBOL:YYYY-MM:YYYY-MM [...]
"""
import io, sys, zipfile, urllib.request, pathlib
import pandas as pd

BASE = "https://data.binance.vision/data/futures/um/monthly/klines/{s}/1m/{s}-1m-{m}.zip"
COLS = ["open_time", "open", "high", "low", "close", "volume", "close_time", "quote_volume",
        "trades", "taker_buy_volume", "taker_buy_quote", "ignore"]


def months(a, b):
    y, m = map(int, a.split("-")); y2, m2 = map(int, b.split("-"))
    while (y, m) <= (y2, m2):
        yield f"{y:04d}-{m:02d}"
        m += 1
        if m == 13: y, m = y + 1, 1


def fetch(sym, a, b, out):
    path = out / f"{sym}_1m.parquet"
    if path.exists():
        print(sym, "cached"); return
    frames = []
    for mo in months(a, b):
        url = BASE.format(s=sym, m=mo)
        try:
            raw = urllib.request.urlopen(url, timeout=120).read()
        except Exception as e:
            print(sym, mo, "skip", e); continue
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            txt = z.read(z.namelist()[0]).decode()
        first = txt.split("\n", 1)[0]
        df = pd.read_csv(io.StringIO(txt), header=0 if first.startswith("open_time") else None, names=COLS)
        frames.append(df[["open_time", "open", "high", "low", "close", "volume", "taker_buy_volume"]])
        print(sym, mo, len(df), flush=True)
    df = pd.concat(frames).drop_duplicates("open_time").sort_values("open_time")
    df = df.astype({c: "float64" for c in ["open", "high", "low", "close", "volume", "taker_buy_volume"]})
    df.to_parquet(path)


if __name__ == "__main__":
    out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
    for spec in sys.argv[2:]:
        s, a, b = spec.split(":")
        fetch(s, a, b, out)
