#!/usr/bin/env python3
"""Tao du lieu gia lap nho (theo schema `listening_history` v1) de chay thu evaluate_recsys.py.

Chi dung numpy. Chay:
    python scripts/gen_synthetic_data.py                 # -> scripts/data/{listening_history,tracks}.csv
    python scripts/gen_synthetic_data.py --users 120 --seed 7

Du lieu co chu y mo phong:
  - so bai nghe moi user lech (co user "cold" < 8 event hop le),
  - ~30% user doi gu giua chung (de Time Decay co y nghia),
  - ~20% event trong phong /party (contextSource=room, Host skip = meta_byHost),
  - bai pho bien lech (long-tail) de Popularity baseline la doi thu dang gom.
Day la du lieu TONG HOP: chi dung de kiem tra pipeline chay dung, KHONG dua so lieu nay vao Chuong 4
nhu ket qua thuc nghiem. Hay thay bang CSV xuat tu Firestore khi co du lieu that.
"""
from __future__ import annotations

import argparse
import csv
import string
from pathlib import Path

import numpy as np

DAY_MS = 86_400_000
T0_MS = 1_780_000_000_000  # moc co dinh -> chay lai cung seed ra cung ket qua
GENRES = ["pop", "ballad", "rap", "edm", "rock", "indie", "rnb", "lofi"]
MOODS = ["happy", "sad", "chill", "energetic"]
TAGS = ["love", "party", "study", "road-trip", "night", "workout", "summer", "heartbreak"]
ALNUM = np.array(list(string.ascii_letters + string.digits))

EVENT_COLUMNS = [
    "schemaVersion", "eventId", "userId", "trackId", "mediaSource", "contextSource", "roomId",
    "eventType", "listenedDurationMs", "trackDurationMs", "completionRatio", "timestamp", "meta_byHost", "synthetic",
]
TRACK_COLUMNS = ["trackId", "title", "artistId", "genres", "tags", "language", "mood"]


def fs_id(rng: np.random.Generator) -> str:
    """20 ky tu alnum, giong dang Firestore document ID."""
    return "".join(rng.choice(ALNUM, 20))


def make_catalogue(rng, n_tracks, n_artists):
    artists = [{"id": f"artist_{i:02d}", "genre": GENRES[i % len(GENRES)], "lang": "vi" if i % 3 else "en"} for i in range(n_artists)]
    pop_rank = rng.permutation(n_tracks)
    tracks = []
    for i in range(n_tracks):
        a = artists[int(rng.integers(n_artists))]
        genres = [a["genre"] if rng.random() < 0.8 else GENRES[int(rng.integers(len(GENRES)))]]
        if rng.random() < 0.3:
            genres.append(GENRES[int(rng.integers(len(GENRES)))])
        tracks.append({
            "trackId": fs_id(rng),
            "title": f"Track {i:03d}",
            "artistId": a["id"],
            "genres": sorted(set(genres)),
            "tags": sorted(rng.choice(TAGS, 2, replace=False).tolist()),
            "language": a["lang"],
            "mood": MOODS[int(rng.integers(len(MOODS)))],
            "popularity": 1.0 / (pop_rank[i] + 1) ** 0.7,
        })
    return artists, tracks


def affinity_vector(tracks, fav_genres, fav_artists):
    aff = np.full(len(tracks), 0.05)
    for i, t in enumerate(tracks):
        if set(t["genres"]) & fav_genres:
            aff[i] += 0.55
        if t["artistId"] in fav_artists:
            aff[i] += 0.30
    return aff


def make_user_taste(rng, artists):
    def pick():
        genres = set(rng.choice(GENRES, int(rng.integers(1, 3)), replace=False).tolist())
        pool = [a["id"] for a in artists if a["genre"] in genres] or [a["id"] for a in artists]
        favs = set(rng.choice(pool, min(len(pool), int(rng.integers(1, 4))), replace=False).tolist())
        return genres, favs
    return pick(), pick()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--users", type=int, default=80)
    ap.add_argument("--tracks", type=int, default=240)
    ap.add_argument("--artists", type=int, default=40)
    ap.add_argument("--days", type=int, default=120)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--out-dir", type=Path, default=Path(__file__).resolve().parent / "data")
    args = ap.parse_args()

    rng = np.random.default_rng(args.seed)
    artists, tracks = make_catalogue(rng, args.tracks, args.artists)
    pop = np.array([t["popularity"] for t in tracks]) ** 0.5
    rows = []

    for u in range(args.users):
        user_id = f"user_{u:03d}"
        before, after = make_user_taste(rng, artists)
        drifter = rng.random() < 0.30
        drift_at = args.days * DAY_MS * 0.65
        aff_before = affinity_vector(tracks, *before)
        aff_after = affinity_vector(tracks, *after) if drifter else aff_before
        n_events = int(np.clip(rng.lognormal(mean=np.log(30), sigma=0.9), 3, 90))
        times = np.sort(rng.random(n_events) ** 0.8 * args.days * DAY_MS)

        for rel_t in times:
            aff = aff_after if rel_t >= drift_at else aff_before
            p = aff * pop
            idx = int(rng.choice(len(tracks), p=p / p.sum()))
            a = min(0.9, float(aff[idx]))
            dur_ms = int(rng.integers(150_000, 300_000))
            r = rng.random()
            if r < a:
                etype, ratio = "complete", float(rng.uniform(0.9, 1.0))
            elif r < a + (1 - a) * 0.3:
                etype, ratio = "play", float(rng.uniform(0.2, 0.8))
            else:
                etype, ratio = "skip", float(rng.uniform(1_000, 14_000) / dur_ms)
            in_room = rng.random() < 0.20
            rows.append({
                "schemaVersion": 1,
                "eventId": fs_id(rng),
                "userId": user_id,
                "trackId": tracks[idx]["trackId"],
                "mediaSource": "youtube" if rng.random() < 0.4 else "mp3",
                "contextSource": "room" if in_room else str(rng.choice(["personal", "personal", "recommendation", "search"])),
                "roomId": f"room_{int(rng.integers(10))}" if in_room else "",
                "eventType": etype,
                "listenedDurationMs": int(ratio * dur_ms),
                "trackDurationMs": dur_ms,
                "completionRatio": round(ratio, 4),
                "timestamp": int(T0_MS + rel_t),
                "meta_byHost": bool(in_room and etype == "skip" and rng.random() < 0.3),
                "synthetic": 1,
            })
            # Giong tracker that: du 3 s thi ghi `play` truoc, roi moi toi `complete` / `skip` cua cung lan nghe.
            last = rows[-1]
            if etype != "play" and last["listenedDurationMs"] >= 3000:
                rows.append({**last, "eventId": fs_id(rng), "eventType": "play", "listenedDurationMs": 3000,
                             "completionRatio": round(3000 / dur_ms, 4), "meta_byHost": False,
                             "timestamp": last["timestamp"] - (last["listenedDurationMs"] - 3000)})

    rows.sort(key=lambda x: x["timestamp"])
    args.out_dir.mkdir(parents=True, exist_ok=True)
    with open(args.out_dir / "listening_history.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=EVENT_COLUMNS)
        w.writeheader()
        w.writerows(rows)
    with open(args.out_dir / "tracks.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=TRACK_COLUMNS)
        w.writeheader()
        for t in tracks:
            w.writerow({**{k: t[k] for k in ("trackId", "title", "artistId", "language", "mood")},
                        "genres": "|".join(t["genres"]), "tags": "|".join(t["tags"])})
    print(f"OK: {len(rows)} events, {args.users} users, {len(tracks)} tracks -> {args.out_dir}")


if __name__ == "__main__":
    main()
