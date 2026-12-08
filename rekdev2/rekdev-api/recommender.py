"""
Mesin rekomendasi Content-Based Filtering: TF-IDF + Cosine Similarity,
lalu diurutkan ulang dengan skor kualitas (Wilson) dan popularitas (log owners).

File ini tidak bergantung pada FastAPI, jadi bisa diuji sendiri (lihat test_recommender.py).
"""
import math
import os
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional

import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer

from catalog import Catalog
from text_utils import (
    as_list,
    build_soup,
    clean_text,
    get_stopwords,
    pretty_label,
    short_text,
    to_token,
)

# ---------------------------------------------------------------------------
# buat jaga jaga kalau namanya lupa
# ---------------------------------------------------------------------------
COLUMN_CANDIDATES = {
    "id": ["id"],
    "app_id": ["app_id", "appid"],
    "name": ["name", "title", "game_name"],
    "soup": ["soup"],
    "genres": ["genres", "genre"],
    "tags": ["tags", "tag"],
    "categories": ["categories", "category"],
    "about": ["about", "about_the_game", "description", "short_description"],
    "developer": ["developer", "developers"],
    "release_date": ["release_date", "released"],
    "price": ["price"],
    "header_image": ["header_image", "headerimage", "image", "image_url"],
    "owners": ["owners", "estimated_owners"],
    "owners_mid": ["owners_mid", "owners_estimated"],
    "positive": ["positive"],
    "negative": ["negative"],
    "total_reviews": ["total_reviews"],
    "quality_score": ["quality_score"],
    "popularity_score": ["popularity_score"],
}


def _norm(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(name).lower()).strip("_")


def resolve_columns(available) -> dict:
    """Kembalikan {nama_logis: nama_kolom_asli} untuk kolom yang ditemukan."""
    by_norm = {_norm(c): c for c in available}
    found = {}
    for logical, candidates in COLUMN_CANDIDATES.items():
        for cand in candidates:
            if _norm(cand) in by_norm:
                found[logical] = by_norm[_norm(cand)]
                break
    return found


# ---------------------------------------------------------------------------
# Pengaturan
# ---------------------------------------------------------------------------
@dataclass
class Settings:
    w_sim: float = 0.7          # bobot kemiripan konten (cosine)
    w_quality: float = 0.2      # bobot kualitas (Wilson score)
    w_pop: float = 0.1          # bobot popularitas (log owners)
    candidates: int = 50        # ambil 50 paling mirip, lalu urutkan ulang
    min_sim: float = 0.01       # buang kandidat dengan cosine di bawah ini
    max_features: int = 30000
    min_df: int = 2
    query_weight: int = 3       # pilihan genre/tag pengguna diulang n kali di query

    @classmethod
    def from_env(cls):
        def f(name, default, cast):
            raw = os.environ.get(name)
            return cast(raw) if raw not in (None, "") else default

        return cls(
            w_sim=f("W_SIM", cls.w_sim, float),
            w_quality=f("W_QUALITY", cls.w_quality, float),
            w_pop=f("W_POP", cls.w_pop, float),
            candidates=f("CANDIDATES", cls.candidates, int),
            min_sim=f("MIN_SIM", cls.min_sim, float),
            max_features=f("MAX_FEATURES", cls.max_features, int),
            min_df=f("MIN_DF", cls.min_df, int),
            query_weight=f("QUERY_WEIGHT", cls.query_weight, int),
        )


# ---------------------------------------------------------------------------
# Skor kualitas & popularitas (dipakai hanya jika kolomnya belum ada)
# ---------------------------------------------------------------------------
def wilson_lower_bound(pos, n, z=1.96):
    pos = np.asarray(pos, dtype=float)
    n = np.asarray(n, dtype=float)
    safe_n = np.where(n == 0, 1, n)
    p = pos / safe_n
    denom = 1 + z**2 / safe_n
    centre = p + z**2 / (2 * safe_n)
    margin = z * np.sqrt((p * (1 - p) + z**2 / (4 * safe_n)) / safe_n)
    return np.where(n > 0, (centre - margin) / denom, 0.0)


def _num(series) -> pd.Series:
    return pd.to_numeric(series, errors="coerce")


# ---------------------------------------------------------------------------
# Format tampilan
# ---------------------------------------------------------------------------
def _amount(x: float):
    """Pecah angka menjadi (nilai, satuan): 20000 -> (20, 'rb'), 1500000 -> (1.5, 'jt')."""
    if x >= 1_000_000:
        return x / 1_000_000, "jt"
    if x >= 1_000:
        return x / 1_000, "rb"
    return x, ""


def owners_label(raw, mid) -> str:
    """'20000 - 50000' -> '20–50 rb'. Bila rentang tidak ada, pakai nilai tengah."""
    if isinstance(raw, str):
        m = re.search(r"(\d+)\s*-\s*(\d+)", raw.replace(",", "").replace(".", ""))
        if m:
            lo_v, lo_u = _amount(float(m.group(1)))
            hi_v, hi_u = _amount(float(m.group(2)))
            if lo_u == hi_u or float(m.group(1)) == 0:
                return f"{lo_v:g}–{hi_v:g} {hi_u}".strip()
            return f"{lo_v:g} {lo_u}–{hi_v:g} {hi_u}".strip()
    if mid is not None and not (isinstance(mid, float) and math.isnan(mid)):
        v, u = _amount(float(mid))
        return f"±{v:g} {u}".strip()
    return "-"


def _py(value):
    """Ubah nilai numpy/pandas menjadi tipe Python yang aman untuk JSON."""
    if value is None:
        return None
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating, float)):
        v = float(value)
        return None if math.isnan(v) or math.isinf(v) else v
    if isinstance(value, (pd.Timestamp, datetime)):
        return value.strftime("%Y-%m-%d")
    if value is pd.NaT:
        return None
    return value


# ---------------------------------------------------------------------------
# Mesin
# ---------------------------------------------------------------------------
class Engine:
    def __init__(self, raw_df: pd.DataFrame, settings: Optional[Settings] = None):
        self.settings = settings or Settings()
        self.columns = resolve_columns(raw_df.columns)
        if "name" not in self.columns:
            raise ValueError(
                "Kolom nama game tidak ditemukan. Kolom yang ada: "
                f"{list(raw_df.columns)}. Tambahkan nama kolom Anda ke COLUMN_CANDIDATES['name'] di recommender.py."
            )
        has_text = any(k in self.columns for k in ("soup", "genres", "tags", "about"))
        if not has_text:
            raise ValueError(
                "Tidak ada kolom teks untuk TF-IDF (soup / genres / tags / about). "
                f"Kolom yang ada: {list(raw_df.columns)}"
            )

        df = raw_df[list(self.columns.values())].rename(columns={v: k for k, v in self.columns.items()}).copy()
        rows_input = len(df)
        df = df.dropna(subset=["name"])
        df["name"] = df["name"].astype(str).str.strip()
        df = df[df["name"] != ""]
        dropped_no_name = rows_input - len(df)

        # --- soup buat jaga jaga aja sih intinya kalau soup nya ilang
        self.soup_source = "kolom soup"
        if "soup" in df.columns:
            df["soup"] = df["soup"].fillna("").astype(str)
        else:
            self.soup_source = "dibangun dari genres/tags/about"
            stop = get_stopwords()
            empty = pd.Series([None] * len(df), index=df.index)
            tags = df["tags"] if "tags" in df.columns else empty
            genres = df["genres"] if "genres" in df.columns else empty
            cats = df["categories"] if "categories" in df.columns else empty
            about = df["about"] if "about" in df.columns else empty
            df["soup"] = [build_soup(t, g, c, a, stop=stop) for t, g, c, a in zip(tags, genres, cats, about)]
        before_soup = len(df)
        df = df[df["soup"].str.strip() != ""].reset_index(drop=True)
        self.load_stats = {
            "rows_input": int(rows_input),
            "dropped_no_name": int(dropped_no_name),
            "dropped_empty_soup": int(before_soup - len(df)),
            "rows_used": int(len(df)),
        }
        if df.empty:
            raise ValueError("Semua baris memiliki soup kosong. Periksa hasil cleaning di Colab.")

        self._prepare_scores(df)
        self.df = df

        s = self.settings
        self.vectorizer = TfidfVectorizer(
            max_features=s.max_features,
            min_df=min(s.min_df, max(1, len(df))),
            ngram_range=(1, 1),
            dtype=np.float32,
        )
        self.X = self.vectorizer.fit_transform(df["soup"]).tocsr()
        self.vocab = self.vectorizer.vocabulary_
        self.loaded_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
        self.catalog = Catalog(self)

    # -- skor ---------------------------------------------------------------
    def _prepare_scores(self, df: pd.DataFrame):
        # titik tengah owners yang diambil intinya
        if "owners_mid" in df.columns:
            mid = _num(df["owners_mid"])
        elif "owners" in df.columns:
            rng = df["owners"].astype(str).str.replace(r"[,.]", "", regex=True).str.extract(r"(\d+)\s*-\s*(\d+)")
            mid = (rng[0].astype(float) + rng[1].astype(float)) / 2
        else:
            mid = pd.Series(np.nan, index=df.index)
        df["_owners_mid"] = mid.astype(float)

        # kualitas
        if "quality_score" in df.columns:
            q = _num(df["quality_score"]).fillna(0.0).clip(0, 1)
        elif "positive" in df.columns and "negative" in df.columns:
            pos = _num(df["positive"]).fillna(0)
            neg = _num(df["negative"]).fillna(0)
            q = pd.Series(wilson_lower_bound(pos, pos + neg), index=df.index)
        else:
            q = pd.Series(0.0, index=df.index)
        df["_quality"] = q.astype(float)

        # popularitas
        if "popularity_score" in df.columns:
            p = _num(df["popularity_score"]).fillna(0.0).clip(0, 1)
        elif df["_owners_mid"].notna().any():
            lg = np.log1p(df["_owners_mid"].fillna(0).clip(lower=0))
            rng = lg.max() - lg.min()
            p = (lg - lg.min()) / rng if rng > 0 else lg * 0
        else:
            p = pd.Series(0.0, index=df.index)
        df["_popularity"] = p.astype(float)

        # persen positif untuk tampilan
        if "positive" in df.columns and "negative" in df.columns:
            pos = _num(df["positive"]).fillna(0)
            neg = _num(df["negative"]).fillna(0)
            total = pos + neg
            df["_total_reviews"] = total
            df["_positive_pct"] = np.where(total > 0, pos / total.replace(0, np.nan) * 100, np.nan)
        else:
            if "total_reviews" in df.columns:
                df["_total_reviews"] = _num(df["total_reviews"])
            else:
                df["_total_reviews"] = np.nan
            df["_positive_pct"] = df["_quality"] * 100 if "quality_score" in df.columns else np.nan

    # -- info ---------------------------------------------------------------
    def info(self) -> dict:
        optional = [k for k in COLUMN_CANDIDATES if k not in self.columns]
        return {
            "rows": int(len(self.df)),
            "vocabulary": int(len(self.vocab)),
            "rows_input": self.load_stats["rows_input"],
            "rows_dropped": {
                "no_name": self.load_stats["dropped_no_name"],
                "empty_soup": self.load_stats["dropped_empty_soup"],
            },
            "soup_source": self.soup_source,
            "columns_found": self.columns,
            "columns_missing_optional": optional,
            "weights": {
                "similarity": self.settings.w_sim,
                "quality": self.settings.w_quality,
                "popularity": self.settings.w_pop,
            },
            "loaded_at": self.loaded_at,
        }

    # -- query --------------------------------------------------------------
    def build_query(self, genres, tags, description):
        selected = []
        for item in list(genres or []) + list(tags or []):
            tok = to_token(item)
            if tok and tok not in selected:
                selected.append(tok)
        desc_clean = clean_text(description)  # tanpa stopword, lihat catatan di text_utils
        query = ((" ".join(selected) + " ") * self.settings.query_weight + desc_clean).strip()
        known = [t for t in selected if t in self.vocab]
        unknown = [t for t in selected if t not in self.vocab]
        desc_known = [w for w in desc_clean.split() if w in self.vocab]
        return query, known, unknown, desc_known, len(desc_clean.split())

    # -- rekomendasi --------------------------------------------------------
    def recommend(self, genres=None, tags=None, description="", top_k=20) -> dict:
        s = self.settings
        query, known, unknown, desc_known, desc_total = self.build_query(genres, tags, description)
        meta = {
            "query": query,
            "known_terms": known,
            "unknown_terms": unknown,
            "description_words_used": len(desc_known),
            "description_words_total": desc_total,
            "total_games": int(len(self.df)),
        }

        q = self.vectorizer.transform([query])
        if q.nnz == 0:
            meta["reason"] = "no_known_terms"
            return {"results": [], "meta": meta}

        sims = np.asarray((self.X @ q.T).todense()).ravel()
        n = len(sims)
        k = max(1, min(s.candidates, n))
        idx = np.argpartition(-sims, k - 1)[:k] if k < n else np.arange(n)
        idx = idx[sims[idx] >= s.min_sim]
        if idx.size == 0:
            meta["reason"] = "below_min_similarity"
            return {"results": [], "meta": meta}

        sim_c = sims[idx]
        sim_rel = sim_c / sim_c.max()  # relatif terhadap kandidat terbaik, skala 0-1
        final = (
            s.w_sim * sim_rel
            + s.w_quality * self.df["_quality"].to_numpy()[idx]
            + s.w_pop * self.df["_popularity"].to_numpy()[idx]
        )
        order = np.argsort(-final, kind="stable")[: max(1, int(top_k))]

        results = []
        for rank, o in enumerate(order, start=1):
            results.append(self._item(int(idx[o]), float(sim_c[o]), float(final[o]), rank))
        return {"results": results, "meta": meta}

    # -- satu game untuk katalog (tanpa skor kemiripan) ---------------------
    def item(self, i: int) -> dict:
        d = self._item(i, 0.0, 0.0, 0)
        for key in ("rank", "similarity", "finalScore", "label"):
            d.pop(key, None)
        return d

    # -- bentuk respons -----------------------------------------------------
    def _get(self, row, col):
        return _py(row[col]) if col in row.index else None

    def _item(self, i: int, sim: float, final: float, rank: int) -> dict:
        row = self.df.iloc[i]
        genres = [pretty_label(g) for g in as_list(row["genres"])] if "genres" in row.index else []
        tags = [pretty_label(t) for t in as_list(row["tags"])] if "tags" in row.index else []
        all_tags = list(dict.fromkeys(genres + tags))

        app_id = self._get(row, "app_id")
        if app_id is None:
            app_id = self._get(row, "id")
        if isinstance(app_id, float) and app_id.is_integer():
            app_id = int(app_id)

        release = self._get(row, "release_date")
        year = None
        if release is not None:
            m = re.match(r"\s*(\d{4})", str(release))
            year = m.group(1) if m else None

        owners_num = _py(row["_owners_mid"])
        owners = owners_label(row["owners"] if "owners" in row.index else None, owners_num)

        pct = _py(row["_positive_pct"])
        total = _py(row["_total_reviews"])
        if pct is not None and total:
            reviews = f"{pct:.0f}% positif dari {int(total):,} ulasan".replace(",", ".")
        elif pct is not None:
            reviews = f"{pct:.0f}% positif"
        else:
            reviews = "Belum ada data ulasan"

        label = "PALING MIRIP" if rank == 1 else "COCOK UNTUK IDEMU" if rank <= 3 else "MASIH RELEVAN"
        about = row["about"] if "about" in row.index else ""

        return {
            "rank": rank,
            "id": app_id if app_id is not None else i,
            "appId": app_id,
            "title": row["name"],
            "name": row["name"],
            "genres": genres,
            "tags": tags[:8],
            "allTags": all_tags[:12],
            "description": short_text(about),
            "developer": self._get(row, "developer") or "",
            "releaseDate": str(release) if release is not None else "",
            "releaseYear": year,
            "year": year or "-",
            "price": self._get(row, "price"),
            "owners": owners,
            "ownersNum": owners_num if owners_num is not None else 0,
            "headerImage": self._get(row, "header_image") or "",
            "positivePct": None if pct is None else round(pct, 1),
            "reviews": reviews,
            "similarity": round(sim * 100),
            "finalScore": round(final, 4),
            "label": label,
        }