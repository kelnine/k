import pathlib, functools
import engine as E

DATA = pathlib.Path("/tmp/claude-0/-home-user-k/61190c48-01ad-5d95-865b-c28a82bd03d4/scratchpad/data")
TICK = {"BTCUSDT": 0.1, "ETHUSDT": 0.01, "SOLUSDT": 0.01, "HYPEUSDT": 0.001, "ZECUSDT": 0.01, "ANTUSDT": 0.001,
        "XRPUSDT": 0.0001, "DOGEUSDT": 0.00001, "SUIUSDT": 0.0001, "LINKUSDT": 0.001}
SYMS = list(TICK)


@functools.lru_cache(maxsize=None)
def one_min(sym):
    return E.load_1m(DATA / f"{sym}_1m.parquet")


@functools.lru_cache(maxsize=None)
def bars(sym, tf):
    return E.resample(one_min(sym), tf)
