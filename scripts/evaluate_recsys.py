#!/usr/bin/env python3
"""Danh gia thuc nghiem he goi y JuowMusic (Chuong 4): Precision@K / Recall@K / NDCG@K.

Chi can: numpy, pandas. Khong can server.

    python scripts/gen_synthetic_data.py                       # (tuy chon) du lieu gia lap de chay thu
    python scripts/evaluate_recsys.py                          # doc scripts/data/*.csv
    python scripts/evaluate_recsys.py --events my_events.csv --tracks my_tracks.csv --ks 5 10

Input
  --events  CSV chuan `listening_history` v1. Cot dung toi: trackId (fallback songId|slug|id), userId,
            eventType (play|complete|skip), listenedDurationMs, completionRatio, contextSource, roomId,
            timestamp (epoch ms HOAC chuoi ISO), meta_byHost (tuy chon).
  --tracks  CSV catalogue: trackId, artistId, genres ("a|b"), tags ("x|y"), language, mood.
Quy trinh
  1. Chia THEO THOI GIAN: 80% event dau (theo timestamp) = train, 20% cuoi = test. Time decay tinh tai moc cat.
  2. Voi moi user: goi y tu catalogue, LOAI cac bai user da nghe tich cuc o train.
     Relevant = bai user nghe tich cuc o test (play>=3s hoac complete) nhung chua nghe o train.
     User khong co relevant nao bi bo qua (bao cao so user).
  3. So sanh 5 phuong phap: Hybrid (JuowMusic) | Content-Based | Item-Based CF | Popularity | Random.
Phan "Hybrid" la ban port tu `src/utils/recommendationEngine.js` (cung cong thuc, cung hang so). Neu doi
cong thuc/hang so o JS thi phai doi CFG o day. Random duoc lay trung binh qua --random-runs lan.
"""
from __future__ import annotations

import argparse
import math
from collections import defaultdict
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
DAY_MS = 86_400_000

# === Phai trung voi DEFAULTS trong recommendationEngine.js ====================
CFG = dict(
    play_min_ms=3000, complete_ratio=0.85, skip_min_ms=3000, skip_max_ms=15000,
    w_play=1.0, w_complete=3.0, w_skip=-1.5, repeat_bonus=0.5, half_life_days=21.0,
    cold_start_events=8, neighbours=30, min_co_listeners=1, cf_shrinkage=5,
    feature_weights=dict(artist=3.0, genre=2.0, tag=1.0, language=1.0, mood=1.0),
    cf_alpha_max=0.6,
)
METHODS = ["Hybrid (JuowMusic)", "Content-Based", "Item-Based CF", "Popularity", "Random"]
SAME_LISTEN_MS = 3 * 3_600_000  # giong SAME_LISTEN_MS o JS


# ----------------------------------------------------------------------------- IO
def to_ms(series: pd.Series) -> pd.Series:
    num = pd.to_numeric(series, errors="coerce")
    if num.notna().all():
        return num.astype("int64")
    dt = pd.to_datetime(series, utc=True, errors="coerce")
    return ((dt - pd.Timestamp("1970-01-01", tz="UTC")) // pd.Timedelta(milliseconds=1)).astype("int64")


def load_events(path: Path) -> pd.DataFrame:
    df = pd.read_csv(path)
    id_cols = [c for c in ("trackId", "songId", "slug", "id") if c in df.columns]  # giong songIdOf() o JS
    if not id_cols:
        raise SystemExit("CSV thieu cot trackId (hoac songId/slug/id).")
    df["track"] = df[id_cols].bfill(axis=1).iloc[:, 0].astype(str)
    df["ts"] = to_ms(df["timestamp"])
    for c, default in (("listenedDurationMs", 0), ("completionRatio", 0)):
        df[c] = pd.to_numeric(df.get(c, default), errors="coerce").fillna(0)
    df["roomId"] = df["roomId"].fillna("").astype(str) if "roomId" in df else ""
    df["contextSource"] = df["contextSource"].fillna("").astype(str) if "contextSource" in df else ""
    by_host = next((c for c in ("meta_byHost", "meta.byHost") if c in df.columns), None)
    df["byHost"] = df[by_host].astype(str).str.lower().isin(["true", "1"]) if by_host else False
    df["userId"] = df["userId"].astype(str)
    return df.sort_values("ts", kind="stable").reset_index(drop=True)


def load_tracks(path: Path) -> dict[str, dict[str, float]]:
    """trackId -> {token: weight}  (giong featureTokens() o JS)."""
    fw = CFG["feature_weights"]
    feats: dict[str, dict[str, float]] = {}
    for row in pd.read_csv(path, dtype=str).fillna("").to_dict("records"):
        toks: dict[str, float] = {}

        def add(prefix, value, weight):
            v = str(value).strip().lower()
            if v:
                toks[f"{prefix}:{v}"] = weight

        add("artist", row.get("artistId") or row.get("artistName", ""), fw["artist"])
        for g in filter(None, row.get("genres", "").split("|")):
            add("genre", g, fw["genre"])
        for t in filter(None, row.get("tags", "").split("|")):
            add("tag", t, fw["tag"])
        add("language", row.get("language", ""), fw["language"])
        add("mood", row.get("mood", ""), fw["mood"])
        feats[row["trackId"]] = toks
    return feats


# ------------------------------------------------- implicit feedback + time decay
def merge_listens(events: list[dict]) -> list[dict]:
    """Giong mergeListens() o JS: `complete` / `skip` co tinh diem THAY THE `play` cua cung lan nghe
    (cung user + bai): nghe het = 3 (khong phai 1 + 3 + thuong), skip som = -1.5 (khong phai -0.5).
    Skip khong mang tin hieu (ngoai 3-15 s) thi giu `play`. Chi chay 1 lan tren event tho."""
    ordered = sorted(events, key=lambda e: (e["ts"], 0 if e["eventType"] == "play" else 1))
    open_plays, replaced = {}, set()
    for e in ordered:
        key = (e["userId"], e["track"])
        if e["eventType"] == "play":
            open_plays[key] = e
            continue
        play = open_plays.pop(key, None)
        is_outcome = e["eventType"] == "complete" or (e["eventType"] == "skip" and event_signal(e) < 0)
        if is_outcome and play is not None and e["ts"] - play["ts"] <= SAME_LISTEN_MS:
            replaced.add(id(play))
    return [e for e in ordered if id(e) not in replaced]


def event_signal(e) -> float:
    t, listened, ratio = e["eventType"], e["listenedDurationMs"], e["completionRatio"]
    if t == "complete" or (t == "play" and ratio >= CFG["complete_ratio"]):
        return CFG["w_complete"]
    if t == "play":
        return CFG["w_play"] if listened >= CFG["play_min_ms"] else 0.0
    if t == "skip":
        if e["byHost"] and (e["contextSource"] == "room" or e["roomId"]):
            return 0.0
        return CFG["w_skip"] if CFG["skip_min_ms"] <= listened <= CFG["skip_max_ms"] else 0.0
    return 0.0


def time_decay(ts: float, now: float) -> float:
    return 0.5 ** (max(0.0, (now - ts) / DAY_MS) / CFG["half_life_days"])


def implicit_scores(events, now):
    scores, pos = defaultdict(float), defaultdict(int)
    for e in events:
        sig = event_signal(e)
        if sig == 0:
            continue
        scores[e["track"]] += sig * time_decay(e["ts"], now)
        if sig > 0:
            pos[e["track"]] += 1
    for t, n in pos.items():
        if n > 1:
            scores[t] += CFG["repeat_bonus"] * math.log2(n)
    return dict(scores)


def usable_events(events) -> int:
    return sum(1 for e in events if event_signal(e) != 0)


# ------------------------------------------------------------------- scoring parts
def cosine(a: dict, b: dict) -> float:
    na = sum(v * v for v in a.values())
    nb = sum(v * v for v in b.values())
    if not na or not nb:
        return 0.0
    small, large = (a, b) if len(a) <= len(b) else (b, a)
    dot = sum(v * large[k] for k, v in small.items() if k in large)
    return dot / math.sqrt(na * nb)


def min_max(d: dict) -> dict:
    """Giong minMax() o JS: chuan hoa CHI tren cac key dang co trong dict."""
    if not d:
        return d
    lo, hi = min(d.values()), max(d.values())
    if hi == lo:
        return {k: (1.0 if hi > 0 else 0.0) for k in d}
    return {k: (v - lo) / (hi - lo) for k, v in d.items()}


def user_vector(scores, feats):
    vec: dict[str, float] = defaultdict(float)
    for t, s in scores.items():
        for tok, w in feats.get(t, {}).items():
            vec[tok] += s * w
    return vec


def content_scores(vec, feats, candidates):
    return {c: max(0.0, cosine(vec, feats.get(c, {}))) for c in candidates}


def build_item_similarity(user_scores: dict[str, dict[str, float]]):
    item_vec: dict[str, dict[str, float]] = defaultdict(dict)
    pairs: dict[tuple, list] = {}
    for u, items in user_scores.items():
        liked = [(t, s) for t, s in items.items() if s > 0]
        for t, s in liked:
            item_vec[t][u] = s
        for i in range(len(liked)):
            for j in range(i + 1, len(liked)):
                (a, sa), (b, sb) = liked[i], liked[j]
                key = (a, b) if a < b else (b, a)
                p = pairs.setdefault(key, [0.0, 0])
                p[0] += sa * sb
                p[1] += 1
    norms = {t: math.sqrt(sum(v * v for v in vec.values())) for t, vec in item_vec.items()}
    nb: dict[str, list] = defaultdict(list)
    for (a, b), (dot, n) in pairs.items():
        if n < CFG["min_co_listeners"]:
            continue
        sim = dot / (norms[a] * norms[b]) * (n / (n + CFG["cf_shrinkage"]))
        if sim > 0:
            nb[a].append((b, sim))
            nb[b].append((a, sim))
    return {t: sorted(l, key=lambda x: -x[1])[: CFG["neighbours"]] for t, l in nb.items()}


def cf_scores(user_scores, sim):
    out: dict[str, float] = defaultdict(float)
    for j, pref in user_scores.items():
        if pref <= 0:
            continue
        for c, s in sim.get(j, []):
            out[c] += s * pref
    return dict(out)


def popularity_scores(train_events, now):
    out: dict[str, float] = defaultdict(float)
    for e in train_events:
        sig = event_signal(e)
        if sig > 0:
            out[e["track"]] += sig * time_decay(e["ts"], now)
    return dict(out)


def hybrid_scores(user_sc, n_usable, feats, candidates, sim, pop):
    conf = min(1.0, n_usable / CFG["cold_start_events"])
    cb = min_max(content_scores(user_vector(user_sc, feats), feats, candidates))
    cf = min_max(cf_scores(user_sc, sim))
    pn = min_max(pop)
    alpha = CFG["cf_alpha_max"] * conf
    out = {}
    for c in candidates:
        personal = (1 - alpha) * cb.get(c, 0.0) + alpha * cf.get(c, 0.0)
        out[c] = conf * personal + (1 - conf) * (0.5 * pn.get(c, 0.0) + 0.5 * cb.get(c, 0.0))
    return out


def rank(scores: dict, candidates, exclude: set, k: int):
    pool = [c for c in candidates if c not in exclude]
    pool.sort(key=lambda c: (-scores.get(c, 0.0), c))  # tie -> id tang dan, tat dinh
    return pool[:k]


# ------------------------------------------------------------------------ metrics
def metrics_at_k(ranked, relevant: set, k: int):
    hits = [1 if t in relevant else 0 for t in ranked[:k]]
    h = sum(hits)
    dcg = sum(g / math.log2(i + 2) for i, g in enumerate(hits))
    idcg = sum(1 / math.log2(i + 2) for i in range(min(len(relevant), k)))
    return h / k, h / len(relevant), (dcg / idcg if idcg else 0.0)


# --------------------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--events", type=Path, default=HERE / "data" / "listening_history.csv")
    ap.add_argument("--tracks", type=Path, default=HERE / "data" / "tracks.csv")
    ap.add_argument("--out-dir", type=Path, default=HERE / "out")
    ap.add_argument("--ks", type=int, nargs="+", default=[5, 10])
    ap.add_argument("--split", type=float, default=0.8, help="ti le train theo thoi gian")
    ap.add_argument("--random-runs", type=int, default=20)
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    feats = load_tracks(args.tracks)
    ev = load_events(args.events)
    unknown = ~ev["track"].isin(feats)
    if unknown.any():
        print(f"[canh bao] bo {int(unknown.sum())} event co trackId khong co trong tracks.csv")
        ev = ev[~unknown].reset_index(drop=True)
    candidates = sorted(feats)
    cut = int(ev["ts"].quantile(args.split))
    train_df, test_df = ev[ev["ts"] <= cut], ev[ev["ts"] > cut]
    # gop SAU khi chia de event o test khong anh huong tap train
    train, test = merge_listens(train_df.to_dict("records")), merge_listens(test_df.to_dict("records"))
    synthetic = "synthetic" in ev.columns and bool((ev["synthetic"] == 1).any())
    data_label = "DU LIEU GIA LAP (synthetic)" if synthetic else "du lieu that"
    print(f"*** {data_label}: {args.events.name} ***")
    print(f"Da gop {len(train_df) + len(test_df) - len(train) - len(test)} event 'play' vao 'complete'/'skip' cung lan nghe")
    print(f"Cat thoi gian tai {pd.to_datetime(cut, unit='ms', utc=True):%Y-%m-%d %H:%M} UTC | "
          f"train={len(train)} test={len(test)} events | {len(candidates)} bai | {ev['userId'].nunique()} user")

    by_user_train, by_user_test = defaultdict(list), defaultdict(list)
    for e in train:
        by_user_train[e["userId"]].append(e)
    for e in test:
        by_user_test[e["userId"]].append(e)

    now = cut
    user_sc = {u: implicit_scores(evs, now) for u, evs in by_user_train.items()}
    sim = build_item_similarity(user_sc)
    pop = popularity_scores(train, now)
    ks, kmax = args.ks, max(args.ks)

    rows = []  # (user, segment, method, k, P, R, NDCG)
    rng_runs = [np.random.default_rng(args.seed + r) for r in range(args.random_runs)]
    evaluated = 0
    for u, test_evs in by_user_test.items():
        sc = user_sc.get(u, {})
        seen = {t for t, s in sc.items() if s > 0}
        relevant = {e["track"] for e in test_evs if event_signal(e) > 0} - seen
        if not relevant:
            continue
        evaluated += 1
        n_use = usable_events(by_user_train.get(u, []))
        segment = "cold" if n_use < CFG["cold_start_events"] else "warm"
        vec = user_vector(sc, feats)
        lists = {
            "Hybrid (JuowMusic)": rank(hybrid_scores(sc, n_use, feats, candidates, sim, pop), candidates, seen, kmax),
            "Content-Based": rank(content_scores(vec, feats, candidates), candidates, seen, kmax),
            "Item-Based CF": rank(cf_scores(sc, sim), candidates, seen, kmax),
            "Popularity": rank(pop, candidates, seen, kmax),
        }
        pool = [c for c in candidates if c not in seen]
        for method, ranked in lists.items():
            for k in ks:
                rows.append((u, segment, method, k, *metrics_at_k(ranked, relevant, k)))
        for k in ks:  # Random: trung binh qua nhieu lan
            m = np.mean([metrics_at_k([pool[i] for i in g.permutation(len(pool))[:kmax]], relevant, k) for g in rng_runs], axis=0)
            rows.append((u, segment, "Random", k, *m))

    if not rows:
        raise SystemExit("Khong co user nao co relevant item o tap test - can them du lieu.")
    df = pd.DataFrame(rows, columns=["user", "segment", "method", "k", "P", "R", "NDCG"])
    n_seg = df.drop_duplicates("user").segment.value_counts().to_dict()
    print(f"Danh gia {evaluated} user (cold={n_seg.get('cold', 0)}, warm={n_seg.get('warm', 0)}); "
          f"Random = TB {args.random_runs} lan\n")

    def table(sub: pd.DataFrame) -> pd.DataFrame:
        g = sub.groupby(["method", "k"])[["P", "R", "NDCG"]].mean().unstack("k")
        g.columns = [f"{ {'P': 'Precision', 'R': 'Recall', 'NDCG': 'NDCG'}[m] }@{k}" for m, k in g.columns]
        order = [f"{n}@{k}" for k in ks for n in ("Precision", "Recall", "NDCG")]
        return g[order].reindex(METHODS)

    args.out_dir.mkdir(parents=True, exist_ok=True)
    out_tables, md = [], [f"> **{data_label}** - nguồn `{args.events.name}`\n"]
    for name, sub in (("all", df), ("warm", df[df.segment == "warm"]), ("cold", df[df.segment == "cold"])):
        if sub.empty:
            continue
        t = table(sub)
        n_u = sub["user"].nunique()
        print(f"== Nhom user: {name} (n={n_u}) ==")
        print(t.to_string(float_format=lambda x: f"{x:.4f}"), "\n")
        out_tables.append(t.assign(segment=name, n_users=n_u, data=data_label).reset_index())
        md.append(f"**Nhóm: {name} (n={n_u})**\n\n| Method | " + " | ".join(t.columns) + " |\n|---|" + "---|" * len(t.columns))
        for m, r in t.iterrows():
            best = r == t[r.index].max()
            md.append(f"| {m} | " + " | ".join(f"**{v:.4f}**" if b else f"{v:.4f}" for v, b in zip(r, best)) + " |")
        md.append("")
    pd.concat(out_tables).to_csv(args.out_dir / "results.csv", index=False, float_format="%.6f")
    df.to_csv(args.out_dir / "results_per_user.csv", index=False, float_format="%.6f")
    (args.out_dir / "results.md").write_text("\n".join(md), encoding="utf-8")
    print(f"Da ghi: {args.out_dir / 'results.csv'} | results_per_user.csv | results.md")


if __name__ == "__main__":
    main()
