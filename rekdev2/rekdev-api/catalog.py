"""
Katalog dan statistik untuk halaman Jelajah Game dan Analisis Pasar
"""
import math
import os
from collections import Counter, defaultdict

import numpy as np
import pandas as pd

from text_utils import as_list, pretty_label, to_token

SORTS = ("popular", "rating", "newest", "name")


def _excluded_genres() -> set:
    raw = os.environ.get("DASHBOARD_EXCLUDE_GENRES", "early_access,free_to_play")
    return {to_token(x) for x in raw.split(",") if x.strip()}


class Catalog:
    def __init__(self, engine):
        self.engine = engine
        df = engine.df
        self.n = len(df)
        self.name_lower = df["name"].str.lower().to_numpy()

        self.genre_sets, self.genre_labels, self.genre_counts = self._index(df, "genres")
        self.tag_sets, self.tag_labels, self.tag_counts = self._index(df, "tags")

        if "release_date" in df.columns:
            ts = pd.to_datetime(df["release_date"], errors="coerce")
            self.release_key = ts.to_numpy().astype("int64")  # NaT -> angka paling kecil, jadi di urutan akhir
        else:
            self.release_key = np.zeros(self.n, dtype="int64")

        self._mask_cache = {}
        self._stats = None

    # ------------------------------------------------------------------ index
    @staticmethod
    def _index(df, column):
        """Himpunan token per baris + label asli + jumlah game per token."""
        if column not in df.columns:
            return None, {}, Counter()
        sets, labels, counts = [], {}, Counter()
        for value in df[column]:
            tokens = set()
            for item in as_list(value):
                tok = to_token(item)
                if not tok:
                    continue
                tokens.add(tok)
                labels.setdefault(tok, pretty_label(item.strip()))
            counts.update(tokens)
            sets.append(tokens)
        return sets, labels, counts

    def _mask(self, kind, token):
        sets = self.genre_sets if kind == "genre" else self.tag_sets
        if sets is None:
            return np.zeros(self.n, dtype=bool)
        key = (kind, token)
        mask = self._mask_cache.get(key)
        if mask is None:
            if len(self._mask_cache) > 300:  # batasi memori
                self._mask_cache.clear()
            mask = np.fromiter((token in s for s in sets), dtype=bool, count=self.n)
            self._mask_cache[key] = mask
        return mask

    # ------------------------------------------------------------------ katalog
    def query(self, q="", genre="", tag="", sort="popular", page=1, page_size=24) -> dict:
        df = self.engine.df
        mask = np.ones(self.n, dtype=bool)

        q = (q or "").strip().lower()
        if q:
            mask &= np.fromiter((q in s for s in self.name_lower), dtype=bool, count=self.n)
        if genre:
            mask &= self._mask("genre", to_token(genre))
        if tag:
            mask &= self._mask("tag", to_token(tag))

        idx = np.flatnonzero(mask)
        if sort not in SORTS:
            sort = "popular"
        if idx.size:
            if sort == "name":
                order = np.argsort(self.name_lower[idx], kind="stable")
            else:
                if sort == "rating":
                    key = df["_quality"].to_numpy()
                    tie = df["_total_reviews"].fillna(0).to_numpy()
                elif sort == "newest":
                    key = self.release_key.astype("float64")
                    tie = df["_owners_mid"].fillna(0).to_numpy()
                else:  # popular
                    key = df["_owners_mid"].fillna(0).to_numpy()
                    tie = df["_quality"].to_numpy()
                # np.lexsort: kunci terakhir = utama. Dibalik tanda untuk urutan menurun.
                order = np.lexsort((-tie[idx], -key[idx]))
            idx = idx[order]

        total = int(idx.size)
        pages = max(1, math.ceil(total / page_size))
        page = min(max(1, page), pages)
        start = (page - 1) * page_size
        chosen = idx[start : start + page_size]
        return {
            "items": [self.engine.item(int(i)) for i in chosen],
            "total": total,
            "page": page,
            "pages": pages,
            "page_size": page_size,
        }

    def facets(self, max_genres=60, max_tags=40) -> dict:
        def top(counts, labels, limit):
            return [
                {"value": tok, "label": labels[tok], "count": int(c)}
                for tok, c in counts.most_common(limit)
            ]

        return {
            "genres": top(self.genre_counts, self.genre_labels, max_genres),
            "tags": top(self.tag_counts, self.tag_labels, max_tags),
            "total_genres": len(self.genre_counts),
            "total_tags": len(self.tag_counts),
        }

    def search_facets(self, kind="tags", q="", limit=30) -> list:
        """Cari genre/tag berdasarkan teks (untuk kolom cari di halaman Cari Game).

        Mencari di SEMUA nilai di data, bukan hanya yang terpopuler, jadi daftar
        tidak perlu ditulis manual di kode.
        """
        counts = self.genre_counts if kind == "genres" else self.tag_counts
        labels = self.genre_labels if kind == "genres" else self.tag_labels
        text = (q or "").strip().lower()
        text_tok = to_token(text)
        matches = []
        for tok, c in counts.items():
            label = labels[tok]
            if not text or text in label.lower() or (text_tok and text_tok in tok):
                starts = label.lower().startswith(text) if text else True
                matches.append((not starts, -c, label, tok))
        matches.sort()
        return [
            {"value": tok, "label": label, "count": int(-neg_c)}
            for _, neg_c, label, tok in matches[: max(1, int(limit))]
        ]

    # ------------------------------------------------------------------ statistik
    def stats(self, max_genres=8) -> dict:
        if self._stats is not None:
            return self._stats
        if self.genre_sets is None:
            raise LookupError("Kolom genres tidak ada di data, statistik genre tidak bisa dihitung.")

        owners = self.engine.df["_owners_mid"].fillna(0).to_numpy(dtype=float)
        excluded = _excluded_genres()
        per_genre, games = defaultdict(float), Counter()
        for tokens, o in zip(self.genre_sets, owners):
            for tok in tokens:
                if tok in excluded:
                    continue
                per_genre[tok] += o
                games[tok] += 1

        ranked = sorted(per_genre.items(), key=lambda kv: kv[1], reverse=True)[:max_genres]
        top_owners = ranked[0][1] if ranked else 0
        genres = [
            {
                "name": self.genre_labels[tok],
                "token": tok,
                "owners": float(o),
                "games": int(games[tok]),
                "percent": round(o / top_owners * 100, 1) if top_owners else 0.0,
            }
            for tok, o in ranked
        ]
        self._stats = {
            "total_games": self.n,
            "total_owners": float(owners.sum()),  # game unik, tidak dobel hitung antar-genre
            "avg_owners_per_genre": float(np.mean([g["owners"] for g in genres])) if genres else 0.0,
            "top_genre": genres[0] if genres else None,
            "genres": genres,
            "excluded_genres": sorted(excluded),
        }
        return self._stats