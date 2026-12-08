"""
Fungsi pembersih teks aja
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

    Mendukung: list/array Python, string 'A, B, C', string token 'a b free_to_play',
    string array Postgres '{A,B}', string list Python "['A', 'B']", serta nilai kosong/NaN.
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
        if "," not in s and re.search(r"\s", s) and s == s.lower():
            # Format hasil cleaning di Colab: token dipisah spasi, tag berkata banyak memakai
            # underscore ("action strategy free_to_play"). Tanpa ini seluruh string dianggap
            # SATU genre/tag. Data mentah ("Free To Play") berhuruf besar sehingga tidak masuk sini.
            items = s.split()
        else:
            items = s.split(",")
    out = []
    for item in items:
        text = str(item).strip().strip('"').strip("'").strip()
        if text:
            out.append(text)
    return out


_ACRONYMS = {
    "rpg", "fps", "jrpg", "arpg", "crpg", "srpg", "mmorpg", "mmo", "pvp", "pve", "vr", "ai",
    "rts", "moba", "tps", "2d", "3d", "4x", "dlc", "ui", "ugc", "fmv", "lgbtq", "cg",
}
_SMALL_WORDS = {"a", "an", "and", "of", "the", "to", "in", "on", "vs"}
# pasangan kata yang lazimnya memakai tanda hubung: ("co", "op") -> "Co-op"
_HYPHEN_PAIRS = {
    ("co", "op"): "Co-op",
    ("single", "player"): "Single-player",
    ("multi", "player"): "Multi-player",
    ("turn", "based"): "Turn-Based",
    ("real", "time"): "Real-Time",
    ("sci", "fi"): "Sci-fi",
    ("first", "person"): "First-Person",
    ("third", "person"): "Third-Person",
    ("top", "down"): "Top-Down",
    ("side", "scroller"): "Side-Scroller",
}


def pretty_label(value) -> str:
    """Nama tampilan yang rapi dari token: 'free_to_play' -> 'Free to Play', 'co_op' -> 'Co-op'.

    Nilai yang sudah berformat tampilan ("Open World", "Co-op") dikembalikan apa adanya.
    Aman untuk round-trip: to_token(pretty_label(t)) == t untuk token apa pun.
    """
    s = str(value).strip()
    if not s or s != s.lower() or " " in s or "-" in s:
        return s
    words = [w for w in s.split("_") if w]
    out, i = [], 0
    while i < len(words):
        pair = words[i : i + 2]
        if len(pair) == 2 and _HYPHEN_PAIRS.get(tuple(pair)):
            out.append(_HYPHEN_PAIRS[tuple(pair)])
            i += 2
            continue
        w = words[i]
        if w in _ACRONYMS:
            out.append(w.upper())
        elif w in _SMALL_WORDS and out:
            out.append(w)
        else:
            out.append(w.capitalize())
        i += 1
    return " ".join(out)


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