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
# [LAMA - sebelum v3.1.1]
# from text_utils import (
#     as_list,
#     build_soup,
#     clean_text,
#     get_stopwords,
#     short_text,
#     to_token,
# )
# [v3.1.1] Tambah is_english_text & tokens_from_list untuk filter deskripsi Kanji/non-Latin
# serta membangun kanal vektor genre+tag secara terpisah.
# [LAMA - sebelum v3.1.1 deskripsi lengkap]
# from text_utils import (
#     as_list,
#     build_soup,
#     clean_text,
#     get_stopwords,
#     is_english_text,
#     short_text,
#     to_token,
#     tokens_from_list,
# )
# [v3.1.1] Tambah plain_text untuk mengirim `fullDescription` tanpa potongan 220 karakter.
from text_utils import (
    as_list,
    build_soup,
    clean_text,
    get_stopwords,
    is_english_text,
    plain_text,
    short_text,
    to_token,
    tokens_from_list,
)

# ---------------------------------------------------------------------------
# Pemetaan nama kolom. Kiri = nama yang dipakai kode, kanan = kemungkinan nama
# di tabel/CSV Anda (huruf besar/kecil, spasi, dan underscore diabaikan).
# Kalau nama kolom Anda berbeda, tambahkan di daftar kanan.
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
    # [v3.1.1] Pengaturan tambahan untuk filter bahasa Inggris dan Dual-Channel Similarity:
    # - english_only_rec: kecualikan game yang deskripsi `about`-nya Kanji/non-Latin dari rekomendasi.
    # - w_meta_channel / w_desc_channel: bobot penggabungan kanal genre+tag dan kanal deskripsi.
    # - cov_weight_meta / cov_weight_desc: porsi cakupan kata/tag query (IDF-weighted) dibanding
    #   cosine TF-IDF penuh, agar deskripsi singkat/copas tidak terhukum panjang `about` asli.
    english_only_rec: bool = True
    w_meta_channel: float = 0.45
    w_desc_channel: float = 0.55
    cov_weight_meta: float = 0.70
    cov_weight_desc: float = 0.60

    @classmethod
    def from_env(cls):
        def f(name, default, cast):
            raw = os.environ.get(name)
            return cast(raw) if raw not in (None, "") else default

        # [v3.1.1] Helper baca boolean dari env (.env) untuk ENGLISH_ONLY_REC
        def b(name, default):
            raw = os.environ.get(name)
            if raw in (None, ""):
                return default
            return str(raw).strip().lower() in ("1", "true", "yes", "on")

        # [LAMA - sebelum v3.1.1]
        # return cls(
        #     w_sim=f("W_SIM", cls.w_sim, float),
        #     w_quality=f("W_QUALITY", cls.w_quality, float),
        #     w_pop=f("W_POP", cls.w_pop, float),
        #     candidates=f("CANDIDATES", cls.candidates, int),
        #     min_sim=f("MIN_SIM", cls.min_sim, float),
        #     max_features=f("MAX_FEATURES", cls.max_features, int),
        #     min_df=f("MIN_DF", cls.min_df, int),
        #     query_weight=f("QUERY_WEIGHT", cls.query_weight, int),
        # )
        return cls(
            w_sim=f("W_SIM", cls.w_sim, float),
            w_quality=f("W_QUALITY", cls.w_quality, float),
            w_pop=f("W_POP", cls.w_pop, float),
            candidates=f("CANDIDATES", cls.candidates, int),
            min_sim=f("MIN_SIM", cls.min_sim, float),
            max_features=f("MAX_FEATURES", cls.max_features, int),
            min_df=f("MIN_DF", cls.min_df, int),
            query_weight=f("QUERY_WEIGHT", cls.query_weight, int),
            english_only_rec=b("ENGLISH_ONLY_REC", cls.english_only_rec),
            w_meta_channel=f("W_META_CHANNEL", cls.w_meta_channel, float),
            w_desc_channel=f("W_DESC_CHANNEL", cls.w_desc_channel, float),
            cov_weight_meta=f("COV_WEIGHT_META", cls.cov_weight_meta, float),
            cov_weight_desc=f("COV_WEIGHT_DESC", cls.cov_weight_desc, float),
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
        df = df.dropna(subset=["name"])
        df["name"] = df["name"].astype(str).str.strip()
        df = df[df["name"] != ""]

        # --- soup: pakai dari Colab bila ada, kalau tidak bangun sendiri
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
        df = df[df["soup"].str.strip() != ""].reset_index(drop=True)
        if df.empty:
            raise ValueError("Semua baris memiliki soup kosong. Periksa hasil cleaning di Colab.")

        self._prepare_scores(df)
        self.df = df

        s = self.settings
        # [LAMA - sebelum v3.1.1 optimasi startup]
        # self.vectorizer = TfidfVectorizer(
        #     max_features=s.max_features,
        #     min_df=min(s.min_df, max(1, len(df))),
        #     ngram_range=(1, 1),
        #     dtype=np.float32,
        # )
        # self.X = self.vectorizer.fit_transform(df["soup"]).tocsr()
        # self.vocab = self.vectorizer.vocabulary_

        # [v3.1.1] Inisialisasi kanal Dual-Channel & filter bahasa Inggris.
        # Cara kerja:
        # 1. Jika kolom `about` dan `genres`/`tags` tersedia, bangun 2 matriks terpisah:
        #    - Kanal Metadata (`_X_meta` + biner `_B_meta`): khusus `tags + genres` (tanpa
        #      terdilusi oleh `categories` Steam atau ribuan kata dari deskripsi `about`).
        #    - Kanal Deskripsi (`_X_desc` + biner `_B_desc`): khusus teks `about` dengan
        #      `sublinear_tf=True` dan `ngram_range=(1, 1)` (cepat di startup & akurat).
        #    Dalam mode Dual-Channel, `self.vectorizer` / `self.X` tidak perlu dibangun
        #    ulang supaya waktu startup hemat ~10 detik dan lebih hemat memori.
        # 2. Jika kolom kurang (mis. dataset hanya menyediakan `soup` dari Colab),
        #    `has_dual_channels` otomatis False dan mesin membangun `self.X` seperti lama.
        # 3. Jika kolom `about` tersedia, hitung `_rec_eligible_mask` memakai `is_english_text`
        #    dengan memakai ulang `desc_texts` yang sudah dibersihkan (hemat ~25 detik startup).
        self._init_v311_channels(df, s)
        if not self.has_dual_channels:
            self.vectorizer = TfidfVectorizer(
                max_features=s.max_features,
                min_df=min(s.min_df, max(1, len(df))),
                ngram_range=(1, 1),
                dtype=np.float32,
            )
            self.X = self.vectorizer.fit_transform(df["soup"]).tocsr()
            self.vocab = self.vectorizer.vocabulary_
        else:
            self.vectorizer = None
            self.X = None
            self.vocab = self._desc_vocab

        self.loaded_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
        self.catalog = Catalog(self)

    def _init_v311_channels(self, df: pd.DataFrame, s: Settings):
        """[v3.1.1] Siapkan kanal metadata/deskripsi terpisah dan mask filter bahasa Inggris."""
        has_meta_cols = "genres" in df.columns or "tags" in df.columns
        has_about_col = "about" in df.columns
        self.has_dual_channels = has_meta_cols and has_about_col

        desc_texts = None
        if has_about_col:
            stop = get_stopwords()
            desc_texts = [clean_text(a, stop=stop) for a in df["about"]]

        self._rec_eligible_mask = None
        if s.english_only_rec and has_about_col:
            self._rec_eligible_mask = np.fromiter(
                (is_english_text(raw, cleaned_text=cl) for raw, cl in zip(df["about"], desc_texts)),
                dtype=bool,
                count=len(df),
            )

        if not self.has_dual_channels:
            self._meta_vec = None
            self._X_meta = None
            self._B_meta = None
            self._meta_vocab = {}
            self._meta_idf = None
            self._desc_vec = None
            self._X_desc = None
            self._B_desc = None
            self._desc_vocab = {}
            self._desc_idf = None
            return

        # --- Kanal Metadata (tags + genres): imputasi tags dari genres bila tags kosong
        empty = pd.Series([None] * len(df), index=df.index)
        tags_col = df["tags"] if "tags" in df.columns else empty
        genres_col = df["genres"] if "genres" in df.columns else empty
        meta_texts = []
        for t, g in zip(tags_col, genres_col):
            t_tok = tokens_from_list(t)
            g_tok = tokens_from_list(g)
            combined = f"{t_tok or g_tok} {g_tok}".strip()
            meta_texts.append(combined if combined else "__empty__")

        self._meta_vec = TfidfVectorizer(
            min_df=1,
            ngram_range=(1, 1),
            sublinear_tf=True,
            dtype=np.float32,
        )
        self._X_meta = self._meta_vec.fit_transform(meta_texts).tocsr()
        self._B_meta = self._X_meta.sign().tocsr()  # matriks biner 1/0 untuk hitung cakupan tag+genre
        self._meta_vocab = self._meta_vec.vocabulary_
        self._meta_idf = self._meta_vec.idf_.astype(np.float32)

        # --- Kanal Deskripsi (khusus teks `about`, tanpa tercampur categories/tag)
        # Pastikan fit tidak pernah gagal jika seluruh baris kebetulan kosong
        if not any(desc_texts):
            desc_texts[0] = "__empty__"

        # [LAMA - sebelum v3.1.1 optimasi]: ngram_range=(1, 2) memakan ~33s saat startup.
        # Unigram (1, 1) dengan sublinear_tf=True berjalan ~5x lebih cepat (~6s).
        self._desc_vec = TfidfVectorizer(
            max_features=s.max_features,
            min_df=min(s.min_df, max(1, len(df))),
            ngram_range=(1, 1),
            sublinear_tf=True,
            dtype=np.float32,
        )
        self._X_desc = self._desc_vec.fit_transform(desc_texts).tocsr()
        self._B_desc = self._X_desc.sign().tocsr()  # matriks biner 1/0 untuk hitung cakupan kata query
        self._desc_vocab = self._desc_vec.vocabulary_
        self._desc_idf = self._desc_vec.idf_.astype(np.float32)

    # -- skor ---------------------------------------------------------------
    def _prepare_scores(self, df: pd.DataFrame):
        # titik tengah owners: dari kolom owners_mid, atau dari rentang "20000 - 50000"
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
        # [LAMA - sebelum v3.1.1]
        # return {
        #     "rows": int(len(self.df)),
        #     "vocabulary": int(len(self.vocab)),
        #     "soup_source": self.soup_source,
        #     "columns_found": self.columns,
        #     "columns_missing_optional": optional,
        #     "weights": {
        #         "similarity": self.settings.w_sim,
        #         "quality": self.settings.w_quality,
        #         "popularity": self.settings.w_pop,
        #     },
        #     "loaded_at": self.loaded_at,
        # }
        # [v3.1.1] Tambahkan info mode dual-channel & jumlah game layak rekomendasi (non-Kanji)
        eligible_rows = (
            int(self._rec_eligible_mask.sum())
            if self._rec_eligible_mask is not None
            else int(len(self.df))
        )
        vocab_count = (
            len(self._desc_vocab) + len(self._meta_vocab)
            if self.has_dual_channels
            else len(self.vocab)
        )
        return {
            "rows": int(len(self.df)),
            "eligible_recommendation_rows": eligible_rows,
            "dual_channel_enabled": bool(self.has_dual_channels),
            "vocabulary": int(vocab_count),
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
        # [LAMA - sebelum v3.1.1]
        # known = [t for t in selected if t in self.vocab]
        # unknown = [t for t in selected if t not in self.vocab]
        # desc_known = [w for w in desc_clean.split() if w in self.vocab]
        # [v3.1.1] Saat dual-channel aktif, cek token genre/tag terhadap kosakata metadata
        # dan kata deskripsi terhadap kosakata `about` agar laporan known/unknown akurat.
        meta_vocab = self._meta_vocab if self.has_dual_channels else self.vocab
        desc_vocab = self._desc_vocab if self.has_dual_channels else self.vocab
        known = [t for t in selected if t in meta_vocab]
        unknown = [t for t in selected if t not in meta_vocab]
        desc_known = [w for w in desc_clean.split() if w in desc_vocab]
        return query, known, unknown, desc_known, len(desc_clean.split())

    def _channel_similarity(self, X, B, idf, q_vec, cov_weight: float) -> np.ndarray:
        """[v3.1.1] Hitung skor kemiripan satu kanal dengan memadukan cakupan query & cosine TF-IDF.

        Cara kerja:
        1. `cos` (TF-IDF cosine): mengukur kesamaan vektor L2 penuh antara query dan dokumen.
           Skor ini menjaga presisi (game yang fokus pada topik query mendapat nilai lebih tinggi).
        2. `cov` (IDF-weighted Query Coverage): menghitung rasio bobot IDF token/frasa query
           yang muncul di dokumen (`B @ q_idf.T / total_q_idf`). Skor ini mencegah teks pendek
           atau hasil copas ~240–1000 karakter terjatuh skornya hanya karena `about` asli jauh
           lebih panjang.
        3. Keduanya digabung: `cov_weight * cov + (1 - cov_weight) * cos`.
        """
        cos = np.asarray((X @ q_vec.T).todense()).ravel()
        q_bin = q_vec.sign()
        q_idf = q_bin.multiply(idf)
        total_idf = float(q_idf.sum())
        if total_idf <= 0:
            return cos
        cov = np.asarray((B @ q_idf.T).todense()).ravel() / total_idf
        return (cov_weight * cov + (1.0 - cov_weight) * cos).clip(0.0, 1.0)

    def _compute_similarity_scores(self, genres=None, tags=None, description=""):
        """[v3.2] Helper bersama untuk menghitung vektor skor kemiripan seluruh game terhadap konsep input.

        Cara kerja:
        - Menggunakan logika Dual-Channel v3.1.1 (atau fallback `soup` tunggal bila kolom kurang).
        - Jika `english_only_rec` aktif, game berdeskripsi non-Latin/Kanji dinolkan skornya.
        - Dipakai bersama oleh `recommend()` dan `analyze_market()` agar konsisten.
        """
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

        if self.has_dual_channels:
            meta_query = " ".join(known)
            desc_query = clean_text(description)
            q_meta = self._meta_vec.transform([meta_query]) if meta_query else None
            q_desc = self._desc_vec.transform([desc_query]) if desc_query else None

            has_meta = q_meta is not None and q_meta.nnz > 0
            has_desc = q_desc is not None and q_desc.nnz > 0
            if not has_meta and not has_desc:
                meta["reason"] = "no_known_terms"
                return None, meta

            if has_meta and has_desc:
                sim_meta = self._channel_similarity(
                    self._X_meta, self._B_meta, self._meta_idf, q_meta, s.cov_weight_meta
                )
                sim_desc = self._channel_similarity(
                    self._X_desc, self._B_desc, self._desc_idf, q_desc, s.cov_weight_desc
                )
                w_total = (s.w_meta_channel + s.w_desc_channel) or 1.0
                sims = (s.w_meta_channel * sim_meta + s.w_desc_channel * sim_desc) / w_total
            elif has_meta:
                sims = self._channel_similarity(
                    self._X_meta, self._B_meta, self._meta_idf, q_meta, s.cov_weight_meta
                )
            else:
                sims = self._channel_similarity(
                    self._X_desc, self._B_desc, self._desc_idf, q_desc, s.cov_weight_desc
                )
        else:
            q = self.vectorizer.transform([query])
            if q.nnz == 0:
                meta["reason"] = "no_known_terms"
                return None, meta
            sims = np.asarray((self.X @ q.T).todense()).ravel()

        if self._rec_eligible_mask is not None:
            sims = np.where(self._rec_eligible_mask, sims, 0.0)

        return sims, meta

    # -- rekomendasi --------------------------------------------------------
    def recommend(self, genres=None, tags=None, description="", top_k=20) -> dict:
        s = self.settings
        # [LAMA - sebelum v3.2] (logika skor dipindah ke _compute_similarity_scores agar bisa dipakai ulang oleh analyze_market)
        # query, known, unknown, desc_known, desc_total = self.build_query(genres, tags, description)
        # meta = {
        #     "query": query,
        #     "known_terms": known,
        #     "unknown_terms": unknown,
        #     "description_words_used": len(desc_known),
        #     "description_words_total": desc_total,
        #     "total_games": int(len(self.df)),
        # }
        # if self.has_dual_channels:
        #     meta_query = " ".join(known)
        #     desc_query = clean_text(description)
        #     q_meta = self._meta_vec.transform([meta_query]) if meta_query else None
        #     q_desc = self._desc_vec.transform([desc_query]) if desc_query else None
        #     has_meta = q_meta is not None and q_meta.nnz > 0
        #     has_desc = q_desc is not None and q_desc.nnz > 0
        #     if not has_meta and not has_desc:
        #         meta["reason"] = "no_known_terms"
        #         return {"results": [], "meta": meta}
        #     if has_meta and has_desc:
        #         sim_meta = self._channel_similarity(
        #             self._X_meta, self._B_meta, self._meta_idf, q_meta, s.cov_weight_meta
        #         )
        #         sim_desc = self._channel_similarity(
        #             self._X_desc, self._B_desc, self._desc_idf, q_desc, s.cov_weight_desc
        #         )
        #         w_total = (s.w_meta_channel + s.w_desc_channel) or 1.0
        #         sims = (s.w_meta_channel * sim_meta + s.w_desc_channel * sim_desc) / w_total
        #     elif has_meta:
        #         sims = self._channel_similarity(
        #             self._X_meta, self._B_meta, self._meta_idf, q_meta, s.cov_weight_meta
        #         )
        #     else:
        #         sims = self._channel_similarity(
        #             self._X_desc, self._B_desc, self._desc_idf, q_desc, s.cov_weight_desc
        #         )
        # else:
        #     q = self.vectorizer.transform([query])
        #     if q.nnz == 0:
        #         meta["reason"] = "no_known_terms"
        #         return {"results": [], "meta": meta}
        #     sims = np.asarray((self.X @ q.T).todense()).ravel()
        # if self._rec_eligible_mask is not None:
        #     sims = np.where(self._rec_eligible_mask, sims, 0.0)

        sims, meta = self._compute_similarity_scores(genres, tags, description)
        if sims is None:
            return {"results": [], "meta": meta}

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

    # -- [v3.2] analisis pasar berbasis konsep ------------------------------
    def analyze_market(self, genres=None, tags=None, description="") -> dict:
        """[v3.2] Hitung Analisis Pasar (kepadatan, estimasi harga USD, sentimen, pembeda, & alasan kemiripan)
        berdasarkan konsep ide (genre, tag, deskripsi) yang dimasukkan pengguna.

        Cara kerja:
        1. Hitung skor kemiripan seluruh dataset dengan `_compute_similarity_scores()`.
        2. Hitung `similar_count` (game yang sama/relevan dengan `sims >= 0.43`) dan pilih
           `cohort_idx` (maks 400 game terdekat, atau fallback top 30 dengan `sims >= 0.22` bila langka).
        3. Dari `cohort_idx`, hitung:
           - Kepadatan pasar (Sepi / Sedang / Padat), tingkat kompetisi, potensi niche, dan badge.
           - Estimasi harga pasar USD (kuartil Q25–Q75, rata-rata Steam, porsi gratis, 5 segmen harga,
             dan rekomendasi harga rilis dari segmen berbayar dengan hit-rate tertinggi).
           - Potensi pemain (rata-rata/median pemilik, peluang tembus >= 50 rb, rata-rata rating positif).
           - Tren rilis hingga 6 tahun terakhir pada niche tersebut.
           - Peluang pembeda (tag yang sudah cocok vs tag pelengkap populer yang belum dipilih user).
           - Alasan kemiripan pada 4 referensi terdekat (irisan genre, tag, dan kata kunci deskripsi).
        """
        s = self.settings
        sims, meta = self._compute_similarity_scores(genres, tags, description)
        if sims is None:
            return {"available": False, "meta": meta}

        strong_idx = np.flatnonzero(sims >= 0.43)
        similar_count = int(strong_idx.size)

        if strong_idx.size >= 12:
            if strong_idx.size > 400:
                top_pos = np.argpartition(-sims[strong_idx], 399)[:400]
                cohort_idx = strong_idx[top_pos]
            else:
                cohort_idx = strong_idx
        else:
            cand = np.flatnonzero(sims >= 0.22)
            if cand.size == 0:
                cand = np.flatnonzero(sims >= s.min_sim)
            if cand.size == 0:
                meta["reason"] = "below_min_similarity"
                return {"available": False, "meta": meta}
            order_cand = cand[np.argsort(-sims[cand], kind="stable")[:30]]
            cohort_idx = order_cand

        # Urutkan cohort dari kemiripan tertinggi ke terendah
        cohort_idx = cohort_idx[np.argsort(-sims[cohort_idx], kind="stable")]

        owners_c = self.df["_owners_mid"].fillna(0).to_numpy(dtype=float)[cohort_idx]
        pct_c = self.df["_positive_pct"].to_numpy(dtype=float)[cohort_idx]
        valid_pct = pct_c[~np.isnan(pct_c)]

        avg_owners = round(float(owners_c.mean()), 0) if owners_c.size else 0.0
        median_owners = float(np.median(owners_c)) if owners_c.size else 0.0
        hit_rate = round(float((owners_c >= 50_000).mean() * 100), 1) if owners_c.size else 0.0
        avg_positive_pct = round(float(valid_pct.mean()), 1) if valid_pct.size else None

        # 1. Kepadatan pasar + badge
        if similar_count < 25:
            level, label, competition = "sepi", "Sepi", "Mudah"
            gauge_score = int(min(32, max(8, round(similar_count / 25 * 32))))
        elif similar_count <= 130:
            level, label, competition = "sedang", "Sedang", "Sedang"
            gauge_score = int(34 + round((similar_count - 25) / 105 * 33))
        else:
            level, label, competition = "padat", "Padat", "Sulit"
            gauge_score = int(min(98, 68 + round(min(similar_count - 130, 800) / 800 * 30)))

        if level == "sepi" and (hit_rate >= 20 or (avg_positive_pct is not None and avg_positive_pct >= 72)):
            badge, niche_potential = "OPTIMAL", "Sangat Baik"
        elif level == "sepi":
            badge, niche_potential = "BAIK", "Cukup Baik"
        elif level == "sedang" and hit_rate >= 22:
            badge, niche_potential = "OPTIMAL", "Sangat Baik"
        elif level == "sedang":
            badge, niche_potential = "BAIK", "Baik"
        elif level == "padat" and hit_rate >= 30:
            badge, niche_potential = "BAIK", "Kompetitif"
        else:
            badge, niche_potential = "WASPADA", "Ketat / Menantang"

        # 2. Estimasi harga pasar (USD)
        if "price" in self.df.columns:
            prc_c = _num(self.df["price"]).to_numpy(dtype=float)[cohort_idx]
        else:
            prc_c = np.full(cohort_idx.size, np.nan, dtype=float)
        valid_p_mask = ~np.isnan(prc_c)
        valid_p = prc_c[valid_p_mask]
        paid_p = valid_p[valid_p > 0]
        free_share = round(float((valid_p == 0).mean() * 100), 1) if valid_p.size else 0.0
        avg_price = round(float(valid_p.mean()), 2) if valid_p.size else None
        paid_avg_price = round(float(paid_p.mean()), 2) if paid_p.size else None
        paid_median_price = round(float(np.median(paid_p)), 2) if paid_p.size else None

        if paid_p.size >= 2:
            q25, q75 = np.percentile(paid_p, [25, 75])
            range_low = round(float(q25), 2)
            range_high = round(float(max(q75, q25)), 2)
        elif paid_p.size == 1:
            range_low = range_high = round(float(paid_p[0]), 2)
        else:
            range_low = range_high = 0.0 if valid_p.size else None

        price_tiers = []
        tier_defs = [
            ("free", "Gratis ($0)", valid_p_mask & (prc_c == 0), None, None),
            ("under_5", "< $5", valid_p_mask & (prc_c > 0) & (prc_c < 5), 2.99, 4.99),
            ("5_to_10", "$5 – $9.99", valid_p_mask & (prc_c >= 5) & (prc_c < 10), 6.99, 9.99),
            ("10_to_20", "$10 – $19.99", valid_p_mask & (prc_c >= 10) & (prc_c < 20), 11.99, 16.99),
            ("20_plus", "$20+", valid_p_mask & (prc_c >= 20), 19.99, 24.99),
        ]
        best_tier = None
        best_tier_score = -1.0
        total_valid_p = int(valid_p_mask.sum())
        for key, t_label, bmask, rec_lo, rec_hi in tier_defs:
            cnt = int(bmask.sum())
            sub_own = owners_c[bmask]
            sub_pct = pct_c[bmask]
            sub_pct_v = sub_pct[~np.isnan(sub_pct)]
            t_hit = round(float((sub_own >= 50_000).mean() * 100), 1) if cnt else 0.0
            t_avg_own = round(float(sub_own.mean()), 0) if cnt else 0.0
            t_pos = round(float(sub_pct_v.mean()), 1) if sub_pct_v.size else None
            price_tiers.append(
                {
                    "key": key,
                    "label": t_label,
                    "games": cnt,
                    "percent": round(cnt / total_valid_p * 100, 1) if total_valid_p else 0.0,
                    "avg_owners": t_avg_own,
                    "hit_rate": t_hit,
                    "avg_positive_pct": t_pos,
                }
            )
            min_samples = 3 if paid_p.size >= 8 else 1
            if key != "free" and cnt >= min_samples:
                score_t = t_hit * 0.7 + (t_pos if t_pos is not None else 70.0) * 0.3
                if score_t > best_tier_score:
                    best_tier_score = score_t
                    best_tier = (key, t_label, t_hit, rec_lo, rec_hi)

        if best_tier is not None:
            rec_key, rec_tier_label, rec_hit, rec_low, rec_high = best_tier
            if free_share >= 60:
                rec_note = (
                    f"{free_share}% game serupa berstatus Gratis (Free-to-Play); "
                    f"bila memilih model berbayar, segmen {rec_tier_label} punya peluang tembus tertinggi ({rec_hit}%)."
                )
            else:
                rec_note = f"Segmen {rec_tier_label} mencatat peluang tembus tertinggi ({rec_hit}%) di antara game serupa."
        elif paid_median_price is not None:
            rec_key = "custom"
            rec_low = round(max(0.99, paid_median_price * 0.85), 2)
            rec_high = round(max(rec_low, paid_median_price * 1.15), 2)
            rec_note = f"Mengikuti median harga berbayar di niche ini (${paid_median_price:.2f})."
        elif valid_p.size:
            rec_key, rec_low, rec_high = "free", 0.0, 0.0
            rec_note = "Mayoritas game serupa berstatus Gratis ($0)."
        else:
            rec_key, rec_low, rec_high = None, None, None
            rec_note = "Data harga belum tersedia untuk niche ini."

        # 3. Tren rilis hingga 6 tahun terakhir
        yearly_trends = []
        if "release_date" in self.df.columns:
            yrs = pd.to_datetime(self.df["release_date"].iloc[cohort_idx], errors="coerce").dt.year.fillna(0).to_numpy(dtype=int)
            by_yr = {}
            for pos_i, yr in enumerate(yrs):
                if 1990 <= yr <= 2100:
                    by_yr.setdefault(int(yr), []).append(pos_i)
            for yr in sorted(by_yr.keys())[-6:]:
                idxs = by_yr[yr]
                sub_o = owners_c[idxs]
                yearly_trends.append(
                    {
                        "year": yr,
                        "games": len(idxs),
                        "avg_owners": round(float(sub_o.mean()), 0),
                        "hit_rate": round(float((sub_o >= 50_000).mean() * 100), 1),
                    }
                )

        # 4. Peluang pembeda & irisan tag
        user_genre_tokens = {to_token(g) for g in (genres or []) if to_token(g)}
        user_tag_tokens = {to_token(t) for t in (tags or []) if to_token(t)}
        user_all_tokens = user_genre_tokens | user_tag_tokens
        genre_label_tokens = set(self.catalog.genre_labels.keys())

        tag_positions = {}
        tag_display = {}
        if "tags" in self.df.columns:
            for pos_i, raw_tags in enumerate(self.df["tags"].iloc[cohort_idx]):
                seen_row = set()
                for item in as_list(raw_tags):
                    tok = to_token(item)
                    if not tok or tok in seen_row:
                        continue
                    seen_row.add(tok)
                    tag_display.setdefault(tok, item.strip())
                    tag_positions.setdefault(tok, []).append(pos_i)

        matched_tags = []
        for tok in sorted(user_all_tokens):
            idxs = tag_positions.get(tok, [])
            if idxs:
                matched_tags.append(
                    {
                        "name": tag_display.get(tok, tok),
                        "token": tok,
                        "games": len(idxs),
                        "share_pct": round(len(idxs) / len(cohort_idx) * 100, 1),
                    }
                )
        matched_tags.sort(key=lambda x: x["games"], reverse=True)

        diff_candidates = [
            (tok, idxs)
            for tok, idxs in tag_positions.items()
            if tok not in user_all_tokens and tok not in genre_label_tokens
        ]
        diff_candidates.sort(key=lambda kv: len(kv[1]), reverse=True)
        differentiation_tags = []
        for tok, idxs in diff_candidates[:6]:
            sub_o = owners_c[idxs]
            differentiation_tags.append(
                {
                    "name": tag_display.get(tok, tok),
                    "token": tok,
                    "games": len(idxs),
                    "share_pct": round(len(idxs) / len(cohort_idx) * 100, 1),
                    "avg_owners": round(float(sub_o.mean()), 0),
                    "hit_rate": round(float((sub_o >= 50_000).mean() * 100), 1),
                }
            )

        # 5. Alasan kemiripan pada 4 referensi terdekat
        stop = get_stopwords()
        desc_words_ordered = []
        for w in clean_text(description, stop=stop).split():
            if w not in desc_words_ordered:
                desc_words_ordered.append(w)

        similarity_reasons = []
        for idx_i in cohort_idx[:4]:
            row = self.df.iloc[int(idx_i)]
            g_list = as_list(row["genres"]) if "genres" in row.index else []
            t_list = as_list(row["tags"]) if "tags" in row.index else []
            g_tok_map = {to_token(x): x for x in g_list if to_token(x)}
            t_tok_map = {to_token(x): x for x in t_list if to_token(x)}

            m_genres = [g_tok_map[tok] for tok in user_genre_tokens if tok in g_tok_map]
            m_tags = [t_tok_map[tok] for tok in (user_all_tokens) if tok in t_tok_map and t_tok_map[tok] not in m_genres]

            about_words = set(clean_text(row["about"] if "about" in row.index else "", stop=stop).split())
            m_keywords = [w for w in desc_words_ordered if w in about_words][:4]

            parts = []
            if m_genres:
                parts.append(f"Sama-sama bergenre {', '.join(m_genres[:2])}")
            if m_tags:
                parts.append(f"berbagi tag {', '.join(m_tags[:3])}")
            if m_keywords:
                parts.append(f"memuat kata kunci konsep: {', '.join(m_keywords)}")
            if parts:
                reason_text = "; ".join(parts) + "."
                reason_text = reason_text[0].upper() + reason_text[1:]
            else:
                reason_text = "Memiliki kemiripan pola tag dan deskripsi umum dengan konsep Anda."

            item_data = self._item(int(idx_i), float(sims[int(idx_i)]), 0.0, 0)
            similarity_reasons.append(
                {
                    "id": item_data["id"],
                    "appId": item_data["appId"],
                    "title": item_data["title"],
                    "headerImage": item_data["headerImage"],
                    "similarity": item_data["similarity"],
                    "owners": item_data["owners"],
                    "price": item_data["price"],
                    "genres": item_data["genres"],
                    "reason": reason_text,
                    "matchedGenres": m_genres,
                    "matchedTags": m_tags,
                    "matchedKeywords": m_keywords,
                }
            )

        return {
            "available": True,
            "meta": {**meta, "cohort_size": int(cohort_idx.size)},
            "density": {
                "similar_count": similar_count,
                "cohort_size": int(cohort_idx.size),
                "level": level,
                "label": label,
                "competition": competition,
                "niche_potential": niche_potential,
                "badge": badge,
                "gauge_score": gauge_score,
            },
            "pricing": {
                "currency": "USD",
                "range_low": range_low,
                "range_high": range_high,
                "avg_price": avg_price,
                "paid_avg_price": paid_avg_price,
                "paid_median_price": paid_median_price,
                "free_share": free_share,
                "recommended_low": rec_low,
                "recommended_high": rec_high,
                "recommended_tier_key": rec_key,
                "recommendation_note": rec_note,
                "price_tiers": price_tiers,
            },
            "demand": {
                "avg_owners": avg_owners,
                "median_owners": median_owners,
                "hit_rate": hit_rate,
                "avg_positive_pct": avg_positive_pct,
                "yearly_trends": yearly_trends,
            },
            "niche_insights": {
                "matched_tags": matched_tags,
                "differentiation_tags": differentiation_tags,
                "similarity_reasons": similarity_reasons,
            },
        }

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
        genres = as_list(row["genres"]) if "genres" in row.index else []
        tags = as_list(row["tags"]) if "tags" in row.index else []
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

        # [LAMA - sebelum v3.1.1 deskripsi lengkap]
        #     "description": short_text(about),
        # [v3.1.1] Simpan ringkasan 220 karakter di `description` untuk kartu hasil/katalog,
        # serta kirim teks lengkap yang sudah dibersihkan di `fullDescription` untuk DetailView.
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
            "fullDescription": plain_text(about),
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
