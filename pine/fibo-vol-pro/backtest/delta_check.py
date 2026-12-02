"""How well do the Pine delta estimates track genuine exchange aggressor volume?

Binance kline archives include taker-buy volume (real aggressor data). TradingView
does not expose it to Pine, so the script must estimate. We compare per chart bar:
  ltf  = 1-minute intrabar classification (Pine request.security_lower_tf method)
  ohlc = OHLC range-position estimate (Pine fallback)
  color= original script (whole bar volume to buyers or sellers by candle color)
"""
import numpy as np, pandas as pd, common as C

rows = []
for sym in ["BTCUSDT", "ETHUSDT", "SOLUSDT", "HYPEUSDT", "ZECUSDT"]:
    for tf in [1, 5, 15, 60]:
        df = C.bars(sym, tf)
        v = df.volume.values
        true = 2 * df.taker_buy_volume.values - v
        cands = {"ohlc": 2 * df.ohlc_buy.values - v,
                 "color": np.where(df.close > df.open, v, np.where(df.close < df.open, -v, 0.0))}
        if tf > 1:
            cands["ltf"] = 2 * df.ltf_buy.values - v
        for k, est in cands.items():
            ok = np.isfinite(est) & np.isfinite(true)
            corr = np.corrcoef(est[ok], true[ok])[0, 1]
            sign = (np.sign(est[ok]) == np.sign(true[ok])).mean()
            scale = np.abs(est[ok]).mean() / np.abs(true[ok]).mean()
            rows.append(dict(sym=sym, tf=tf, method=k, corr=round(corr, 3), sign_agree=round(sign, 3), magnitude_ratio=round(scale, 2)))
out = pd.DataFrame(rows)
print(out.pivot_table(index=["tf", "method"], values=["corr", "sign_agree", "magnitude_ratio"], aggfunc="mean").round(3).to_string())
