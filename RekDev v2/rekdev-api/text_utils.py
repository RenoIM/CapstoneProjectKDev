"""
Fungsi pembersih teks.

PENTING: logika di file ini HARUS sama dengan yang Anda pakai di Colab
(fungsi clean_list dan clean_text). Kalau berbeda, token di query tidak akan
cocok dengan token di data dan skor kemiripan menjadi 0.
"""
import re
from html import unescape


# ---------------------------------------------------------------------------
# Token untuk genre / tag / category
# ---------------------------------------------------------------------------
def to_token(value) -> str:
    """'Open World' -> 'open_world', 'Co-op' -> 'co_op'.

    Identik dengan baris ini di Colab:
        re.sub(r'[^a-z0-9]+', '_', i.strip().lower()).strip('_')
    """
    return re.sub(r"[^a-z0-9]+", "_", str(value).strip().lower()).strip("_")


def as_list(value) -> list:
    """Ubah nilai kolom apa pun menjadi list string.

    Mendukung: list/array Python, string 'A, B, C', string array Postgres '{A,B}',
    string list Python "['A', 'B']", serta nilai kosong/NaN.
    """
    if value is None:
        return []
    if hasattr(value, "tolist"):
        value = value.tolist()
    if isinstance(value, (list, tuple, set)):
        items = list(value)
    else:
        if isinstance(value, float) and value != value:  # NaN
            return []
        s = str(value).strip()
        if not s or s.lower() in ("nan", "none", "null"):
            return []
        if (s.startswith("[") and s.endswith("]")) or (s.startswith("{") and s.endswith("}")):
            s = s[1:-1]
        items = s.split(",")
    out = []
    for item in items:
        text = str(item).strip().strip('"').strip("'").strip()
        if text:
            out.append(text)
    return out


def tokens_from_list(items) -> str:
    """['Open World', 'Co-op'] -> 'open_world co_op'  (setara clean_list di Colab)."""
    tokens = [to_token(i) for i in as_list(items)]
    return " ".join(t for t in tokens if t)


# ---------------------------------------------------------------------------
# Teks bebas (About the game / deskripsi dari pengguna)
# ---------------------------------------------------------------------------
_STOPWORDS = None


def get_stopwords() -> set:
    """Stopword Inggris. Memakai NLTK bila tersedia, jika tidak memakai daftar scikit-learn."""
    global _STOPWORDS
    if _STOPWORDS is None:
        try:
            from nltk.corpus import stopwords

            _STOPWORDS = set(stopwords.words("english"))
        except Exception:
            from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS

            _STOPWORDS = set(ENGLISH_STOP_WORDS)
    return _STOPWORDS


def clean_text(value, stop=None) -> str:
    """Setara clean_text di Colab: buang HTML, URL, simbol, stopword, kata <= 2 huruf.

    stop=None  -> tidak membuang stopword (dipakai untuk QUERY, lihat catatan di bawah).
    stop=set   -> membuang stopword (dipakai saat membangun soup dari teks mentah).

    Catatan untuk query: kata yang tidak ada di kosakata TF-IDF otomatis diabaikan,
    jadi stopword tidak perlu dibuang dari query. Ini juga menghindari risiko
    membuang kata yang justru ada di kosakata.
    """
    if value is None or (isinstance(value, float) and value != value):
        return ""
    s = unescape(str(value))
    s = re.sub(r"<[^>]+>", " ", s)
    s = re.sub(r"http\S+|www\.\S+", " ", s)
    s = s.lower()
    s = re.sub(r"[^a-z\s]", " ", s)
    stop = stop or set()
    words = [w for w in s.split() if w not in stop and len(w) > 2]
    return " ".join(words)


def short_text(value, limit=220) -> str:
    """Ringkasan teks untuk kartu hasil: buang HTML dan potong di batas kata."""
    if value is None or (isinstance(value, float) and value != value):
        return ""
    s = unescape(str(value))
    s = re.sub(r"<[^>]+>", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) <= limit:
        return s
    cut = s[:limit].rsplit(" ", 1)[0]
    return cut.rstrip(" ,.;:") + "…"


def plain_text(value, limit: int = 4000) -> str:
    """[v3.1.1] Ambil teks deskripsi lengkap yang bersih dari HTML untuk halaman Detail Game.

    Cara kerja:
    - Berbeda dengan `short_text()` yang memotong di 220 karakter untuk ringkasan kartu,
      `plain_text()` hanya meng-unescape entitas HTML, membuang tag HTML, dan merapikan spasi.
    - Batas aman `limit=4000` hanya memotong entri ekstrem (>4000 karakter) agar respons
      JSON tetap ringan dan cepat.
    """
    if value is None or (isinstance(value, float) and value != value):
        return ""
    s = unescape(str(value))
    s = re.sub(r"<[^>]+>", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    if limit and len(s) > limit:
        cut = s[:limit].rsplit(" ", 1)[0]
        return cut.rstrip(" ,.;:") + "…"
    return s


# ---------------------------------------------------------------------------
# Soup (dipakai bila tabel tidak punya kolom 'soup' dari Colab)
# ---------------------------------------------------------------------------
def build_soup(tags, genres, categories, about, stop=None) -> str:
    """Bobot sama dengan Colab: tags x3, genres x2, categories x1, about x1.

    Bila tags kosong, diisi dari genres (imputasi yang kita sepakati).
    """
    tags_tok = tokens_from_list(tags)
    genres_tok = tokens_from_list(genres)
    cats_tok = tokens_from_list(categories)
    if not tags_tok:
        tags_tok = genres_tok
    about_tok = clean_text(about, stop=stop if stop is not None else get_stopwords())
    soup = (tags_tok + " ") * 3 + (genres_tok + " ") * 2 + cats_tok + " " + about_tok
    return re.sub(r"\s+", " ", soup).strip()


# ---------------------------------------------------------------------------
# [v3.1.1] Deteksi bahasa deskripsi (menyaring teks Kanji / CJK / non-Latin)
# ---------------------------------------------------------------------------
# Pola karakter CJK: Hiragana/Katakana (\u3040-\u30ff), Kanji/Hanzi (\u4e00-\u9fff),
# serta Hangul (\uac00-\ud7af). Dipakai untuk mendeteksi teks deskripsi yang
# tampilannya masih mengandung huruf non-Latin di bagian awal kartu hasil.
_CJK_RE = re.compile(r"[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]")


# [LAMA - sebelum v3.1.1 optimasi fast-path]
# def is_english_text(value, min_latin_ratio: float = 0.75, min_words: int = 3, head_chars: int = 240) -> bool:
#     ...
def is_english_text(
    value,
    min_latin_ratio: float = 0.75,
    min_words: int = 3,
    head_chars: int = 240,
    cleaned_text: str = None,
) -> bool:
    """[v3.1.1] Cek apakah deskripsi layak berbahasa Inggris (bukan Kanji / non-Latin).

    Cara kerja:
    1. Jika `cleaned_text` sudah dihitung sebelumnya oleh Engine, pakai ulang agar tidak
       menjalankan `clean_text()` dua kali pada puluhan ribu baris.
    2. Fast-path C (`raw.isascii()`): bila seluruh karakter murni ASCII, otomatis bebas dari
       Kanji/Cyrillic/non-Latin sehingga tidak perlu menghitung rasio huruf satu per satu.
    3. Jika ada karakter non-ASCII: bersihkan HTML/URL, pastikan cuplikan awal `head_chars`
       tidak memuat CJK/Kanji, dan pastikan rasio huruf Latin (a-z) >= `min_latin_ratio`.
    4. Pastikan jumlah kata bersih >= `min_words` agar teks kosong/simbol saja ditolak.
    """
    if value is None or (isinstance(value, float) and value != value):
        return False

    raw = str(value).strip()
    if not raw:
        return False

    # Pakai ulang hasil clean_text bila sudah tersedia untuk menghemat waktu startup
    if cleaned_text is not None:
        if len(cleaned_text.split()) < min_words:
            return False
    else:
        cleaned = clean_text(raw, stop=get_stopwords())
        if len(cleaned.split()) < min_words:
            return False

    # Fast-path: teks murni ASCII tidak mungkin mengandung huruf Kanji atau non-Latin
    if raw.isascii():
        return True

    plain = unescape(raw)
    plain = re.sub(r"<[^>]+>", " ", plain)
    plain = re.sub(r"http\S+|www\.\S+", " ", plain)
    plain = re.sub(r"\s+", " ", plain).strip()
    if not plain:
        return False

    # Cek cuplikan awal yang tampil di kartu ringkasan (mencegah game dwibahasa
    # yang paragraf pembukanya Kanji lalu di bawahnya baru bahasa Inggris).
    if _CJK_RE.search(plain[:head_chars]):
        return False

    if plain.isascii():
        return True

    # [LAMA - sebelum v3.1.1 optimasi]: iterasi huruf di-skip untuk string ASCII dan hanya
    # dijalankan pada baris yang memang mengandung karakter non-ASCII.
    alpha_all = [c for c in plain if c.isalpha()]
    if not alpha_all:
        return False
    latin_count = sum(1 for c in alpha_all if "a" <= c.lower() <= "z")
    return (latin_count / len(alpha_all)) >= min_latin_ratio
