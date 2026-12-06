"""
Pemuat data. Dua sumber, dipilih lewat DATA_SOURCE di file .env:

  DATA_SOURCE=csv        -> baca file lokal (CSV_PATH). Cocok untuk uji pertama.
  DATA_SOURCE=supabase   -> baca tabel Supabase (SUPABASE_TABLE) per 1000 baris.

Untuk Supabase, hasil unduhan disimpan di cache lokal supaya server yang
di-restart tidak perlu mengunduh 100 ribu+ baris lagi.
"""
import os
import re

import pandas as pd

from recommender import resolve_columns

PAGE_SIZE = 1000  # batas bawaan Supabase per permintaan


def _quote(col: str) -> str:
    """Kolom dengan spasi/huruf besar harus diberi tanda kutip di PostgREST."""
    return col if re.fullmatch(r"[a-z_][a-z0-9_]*", col) else f'"{col}"'


def load_from_csv() -> pd.DataFrame:
    path = os.environ.get("CSV_PATH", "games_clean.csv")
    if not os.path.exists(path):
        raise FileNotFoundError(
            f"File data tidak ditemukan: {path}. Letakkan CSV hasil cleaning di folder rekdev-api "
            "atau atur CSV_PATH di .env."
        )
    if path.lower().endswith(".parquet"):
        return pd.read_parquet(path)
    return pd.read_csv(path)


def load_from_supabase() -> pd.DataFrame:
    from supabase import create_client

    url = os.environ.get("SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_KEY")
    table = os.environ.get("SUPABASE_TABLE")
    if not (url and key and table):
        raise RuntimeError("SUPABASE_URL, SUPABASE_SERVICE_KEY, dan SUPABASE_TABLE wajib diisi di .env")

    client = create_client(url, key)

    # 1) Intip satu baris untuk mengetahui nama kolom yang ada.
    probe = client.table(table).select("*").limit(1).execute().data
    if not probe:
        raise RuntimeError(
            f"Tabel '{table}' kosong atau tidak bisa dibaca. Pastikan nama tabel benar dan "
            "yang dipakai adalah kunci service_role (kunci anon diblokir RLS)."
        )
    available = list(probe[0].keys())
    resolved = resolve_columns(available)
    if not resolved:
        raise RuntimeError(f"Tidak ada kolom yang dikenali di tabel '{table}'. Kolom: {available}")

    # 2) Ambil hanya kolom yang dipakai (jangan ikut screenshots dsb. supaya ringan).
    wanted = list(dict.fromkeys(resolved.values()))
    select_cols = ",".join(_quote(c) for c in wanted)

    # 3) Urutan harus stabil, kalau tidak, halaman bisa tumpang tindih / ada yang terlewat.
    order_col = resolved.get("id") or resolved.get("app_id")
    if not order_col:
        raise RuntimeError("Tabel butuh kolom 'id' atau 'app_id' yang unik untuk pagination yang stabil.")

    rows, start = [], 0
    while True:
        batch = (
            client.table(table)
            .select(select_cols)
            .order(order_col)
            .range(start, start + PAGE_SIZE - 1)
            .execute()
            .data
        ) or []
        rows.extend(batch)
        print(f"[supabase] {len(rows)} baris diunduh", flush=True)
        if len(batch) < PAGE_SIZE:
            break
        start += PAGE_SIZE
    return pd.DataFrame(rows)


def load_games(force_refresh: bool = False) -> pd.DataFrame:
    source = os.environ.get("DATA_SOURCE", "csv").lower()
    if source == "csv":
        return load_from_csv()
    if source != "supabase":
        raise RuntimeError("DATA_SOURCE harus 'csv' atau 'supabase'")

    cache = os.environ.get("CACHE_PATH", "cache/games.pkl")
    if not force_refresh and os.path.exists(cache):
        print(f"[cache] memuat {cache}", flush=True)
        return pd.read_pickle(cache)

    df = load_from_supabase()
    os.makedirs(os.path.dirname(cache) or ".", exist_ok=True)
    df.to_pickle(cache)
    return df
