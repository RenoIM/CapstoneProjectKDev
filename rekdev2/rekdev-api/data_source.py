"""
Muat datanya dari Supabase ke sini, ada yang bisa pakai CSV langsung tapi itu buat cek aja rekomender nya berhasil atau gak
"""
import os
import re
import time

import pandas as pd

from recommender import resolve_columns

PAGE_SIZE = 1000  # batas bawaan Supabase per permintaan
MAX_ATTEMPTS = 3

# Diisi oleh load_games(); dibaca main.py untuk /health
LAST_LOAD: dict = {}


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
    df = pd.read_parquet(path) if path.lower().endswith(".parquet") else pd.read_csv(path)
    LAST_LOAD.clear()
    LAST_LOAD.update({"source": "csv", "path": path, "rows_downloaded": int(len(df))})
    return df


def _client():
    from supabase import create_client

    url = os.environ.get("SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_KEY")
    table = os.environ.get("SUPABASE_TABLE")
    if not (url and key and table):
        raise RuntimeError("SUPABASE_URL, SUPABASE_SERVICE_KEY, dan SUPABASE_TABLE wajib diisi di .env")
    return create_client(url, key), table


def _count_rows(client, table, column):
    """Jumlah baris sebenarnya di tabel (None bila tidak bisa dihitung)."""
    try:
        res = client.table(table).select(column, count="exact").limit(1).execute()
        return int(res.count) if res.count is not None else None
    except Exception as exc:  # hitungan hanya pelengkap; unduhan tetap jalan
        print(f"[supabase] gagal menghitung baris: {exc}", flush=True)
        return None


def _fetch_page(client, table, select_cols, order_col, start, size):
    last_error = None
    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            return (
                client.table(table)
                .select(select_cols)
                .order(order_col)
                .range(start, start + size - 1)
                .execute()
                .data
            ) or []
        except Exception as exc:
            last_error = exc
            print(f"[supabase] halaman mulai {start} gagal (percobaan {attempt}/{MAX_ATTEMPTS}): {exc}", flush=True)
            time.sleep(1.5 * attempt)
    raise RuntimeError(f"Gagal mengunduh data dari baris {start} setelah {MAX_ATTEMPTS} percobaan: {last_error}")


def load_from_supabase() -> pd.DataFrame:
    client, table = _client()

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

    # 2) Urutan harus stabil, kalau tidak, halaman bisa tumpang tindih / ada yang terlewat.
    order_col = resolved.get("id") or resolved.get("app_id")
    if not order_col:
        raise RuntimeError("Tabel butuh kolom 'id' atau 'app_id' yang unik untuk pagination yang stabil.")

    # 3) Berapa baris yang seharusnya diunduh?
    expected = _count_rows(client, table, order_col)
    print(f"[supabase] baris di tabel '{table}': {expected if expected is not None else 'tidak diketahui'}", flush=True)

    # 4) Ambil hanya kolom yang dipakai (jangan ikut screenshots dsb. supaya ringan).
    wanted = list(dict.fromkeys(resolved.values()))
    select_cols = ",".join(_quote(c) for c in wanted)

    rows, start = [], 0
    while expected is None or start < expected:
        batch = _fetch_page(client, table, select_cols, order_col, start, PAGE_SIZE)
        if not batch:
            break
        rows.extend(batch)
        start += len(batch)  # maju sesuai yang DITERIMA, bukan sesuai yang diminta
        print(f"[supabase] {len(rows)}/{expected if expected is not None else '?'} baris diunduh", flush=True)
        if expected is None and len(batch) < PAGE_SIZE:
            break  # tanpa hitungan, halaman pendek dianggap halaman terakhir

    df = pd.DataFrame(rows)
    duplicate_keys = int(df[order_col].duplicated().sum()) if order_col in df.columns else 0
    warnings = []
    if expected is not None and len(df) != expected:
        warnings.append(f"Hanya {len(df)} dari {expected} baris yang berhasil diunduh.")
    if duplicate_keys:
        warnings.append(
            f"Ada {duplicate_keys} nilai '{order_col}' ganda; urutan halaman bisa tidak stabil dan sebagian baris terlewat."
        )
    for w in warnings:
        print(f"[PERINGATAN] {w}", flush=True)

    LAST_LOAD.clear()
    LAST_LOAD.update(
        {
            "source": "supabase",
            "table": table,
            "rows_in_table": expected,
            "rows_downloaded": int(len(df)),
            "order_column": order_col,
            "duplicate_keys": duplicate_keys,
            "warnings": warnings,
            "from_cache": False,
        }
    )
    return df


def load_games(force_refresh: bool = False) -> pd.DataFrame:
    source = os.environ.get("DATA_SOURCE", "csv").lower()
    if source == "csv":
        return load_from_csv()
    if source != "supabase":
        raise RuntimeError("DATA_SOURCE harus 'csv' atau 'supabase'")

    cache = os.environ.get("CACHE_PATH", "cache/games.pkl")
    if not force_refresh and os.path.exists(cache):
        cached = pd.read_pickle(cache)
        # Cache hanya dipakai bila jumlah barisnya masih sama dengan tabel.
        try:
            client, table = _client()
            probe = client.table(table).select("*").limit(1).execute().data
            order_col = resolve_columns(list(probe[0].keys())).get("id") or resolve_columns(list(probe[0].keys())).get("app_id")
            expected = _count_rows(client, table, order_col) if order_col else None
        except Exception as exc:
            print(f"[cache] tidak bisa memverifikasi ke Supabase ({exc}); memakai cache apa adanya", flush=True)
            expected = None
        if expected is None or expected == len(cached):
            print(f"[cache] memuat {cache} ({len(cached)} baris)", flush=True)
            LAST_LOAD.clear()
            LAST_LOAD.update(
                {
                    "source": "supabase",
                    "from_cache": True,
                    "cache_path": cache,
                    "rows_in_table": expected,
                    "rows_downloaded": int(len(cached)),
                    "warnings": [] if expected is not None else ["Cache dipakai tanpa verifikasi ke Supabase."],
                }
            )
            return cached
        print(f"[cache] basi: cache {len(cached)} baris, tabel {expected} baris. Mengunduh ulang...", flush=True)

    df = load_from_supabase()
    os.makedirs(os.path.dirname(cache) or ".", exist_ok=True)
    df.to_pickle(cache)
    return df