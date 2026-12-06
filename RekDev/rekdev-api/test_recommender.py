"""
Tes otomatis mesin rekomendasi dengan data tiruan.

Jalankan di folder rekdev-api:   pytest -q
Tes ini tidak butuh Supabase maupun internet.
"""
import json
import random

import numpy as np
import pandas as pd
import pytest

from recommender import Engine, Settings, owners_label, resolve_columns
from text_utils import as_list, build_soup, clean_text, to_token, tokens_from_list

CLUSTERS = {
    "cozy": dict(
        genres="Simulation, Casual",
        tags="Cozy, Farming Sim, Relaxing, Exploration, Crafting, Singleplayer",
        about="<p>Build a small garden on a distant planet, grow strange plants and befriend friendly villagers.</p>",
    ),
    "horror": dict(
        genres="Action, Adventure",
        tags="Horror, Survival Horror, Atmospheric, Story Rich, Singleplayer",
        about="Escape a haunted mansion filled with ghosts, dark corridors and terrifying monsters at night.",
    ),
    "tactics": dict(
        genres="Strategy",
        tags="Turn-Based Tactics, Strategy, Grid-Based Movement, Singleplayer",
        about="Command a squad of soldiers in turn based battles, plan every move and conquer enemy territory.",
    ),
    "shooter": dict(
        genres="Action",
        tags="FPS, Shooter, Multiplayer, Co-op, Fast-Paced",
        about="Fast online shooter with rifles, grenades and team deathmatch across large arenas.",
    ),
}


def make_df(per_cluster=12, seed=1):
    rng = random.Random(seed)
    rows, app_id = [], 1000
    for name, c in CLUSTERS.items():
        for i in range(per_cluster):
            pos, neg = rng.randint(50, 5000), rng.randint(5, 500)
            lo = rng.choice([0, 20000, 50000, 100000])
            rows.append(
                dict(
                    app_id=app_id,
                    name=f"{name.title()} Game {i}",
                    release_date=f"20{10 + i}-05-01",
                    price=round(rng.uniform(0, 30), 2),
                    header_image=f"https://img.example/{app_id}.jpg",
                    genres=c["genres"],
                    tags=c["tags"],
                    about=c["about"] + f" Unique word{i}extra.",
                    developers="Studio X",
                    owners=f"{lo} - {lo + 50000}",
                    owners_mid=lo + 25000,
                    positive=pos,
                    negative=neg,
                )
            )
            app_id += 1
    return pd.DataFrame(rows)


@pytest.fixture(scope="module")
def engine():
    # min_df=1 karena korpus tes kecil
    return Engine(make_df(), Settings(min_df=1))


# ---------------------------------------------------------------- token
def test_token_matches_colab_clean_list():
    assert to_token("Open World") == "open_world"
    assert to_token("Co-op") == "co_op"
    assert to_token("Choices Matter") == "choices_matter"
    assert to_token("Singleplayer") == "singleplayer"
    assert tokens_from_list("Open World, Co-op") == "open_world co_op"


def test_as_list_handles_every_format():
    assert as_list("Action, RPG") == ["Action", "RPG"]
    assert as_list(["Action", "RPG"]) == ["Action", "RPG"]
    assert as_list(np.array(["Action", "RPG"])) == ["Action", "RPG"]
    assert as_list("{Action,RPG}") == ["Action", "RPG"]
    assert as_list("['Action', 'RPG']") == ["Action", "RPG"]
    assert as_list(None) == [] and as_list(float("nan")) == [] and as_list("") == []


def test_clean_text_strips_html_and_urls():
    out = clean_text("<p>Visit https://x.com NOW!! Build a farm.</p>")
    assert "visit" in out and "farm" in out and "http" not in out and "<" not in out


def test_build_soup_imputes_tags_from_genres():
    soup = build_soup("", "Action, RPG", "", "A big world")
    assert soup.split().count("action") >= 3  # dari tags (x3) hasil imputasi + genres (x2)


# ---------------------------------------------------------------- kolom
def test_resolve_columns_is_case_and_space_insensitive():
    cols = resolve_columns(["AppID", "Name", "Release date", "Header image", "Estimated owners", "Positive"])
    assert cols["app_id"] == "AppID"
    assert cols["release_date"] == "Release date"
    assert cols["header_image"] == "Header image"
    assert cols["owners"] == "Estimated owners"


def test_missing_name_column_gives_clear_error():
    with pytest.raises(ValueError, match="nama game"):
        Engine(pd.DataFrame({"soup": ["a b c"]}))


# ---------------------------------------------------------------- rekomendasi
@pytest.mark.parametrize(
    "genres,tags,desc,cluster",
    [
        (["Simulation"], ["Cozy", "Crafting"], "build a small garden on a planet", "Cozy"),
        (["Action"], ["Horror"], "haunted mansion with ghosts", "Horror"),
        (["Strategy"], ["Turn-Based Tactics"], "turn based battles with squads", "Tactics"),
        (["Action"], ["FPS", "Co-op"], "online shooter with rifles", "Shooter"),
    ],
)
def test_top_results_come_from_matching_cluster(engine, genres, tags, desc, cluster):
    res = engine.recommend(genres, tags, desc, top_k=10)["results"]
    assert len(res) == 10
    assert sum(r["title"].startswith(cluster) for r in res[:5]) == 5


def test_tag_with_space_and_hyphen_are_recognised(engine):
    out = engine.recommend([], ["Turn-Based Tactics", "Co-op"], "")
    assert "turn_based_tactics" in out["meta"]["known_terms"]
    assert "co_op" in out["meta"]["known_terms"]
    assert out["meta"]["unknown_terms"] == []


def test_unknown_terms_are_reported_not_crashing(engine):
    out = engine.recommend([], ["Tag Yang Tidak Ada"], "")
    assert out["results"] == []
    assert out["meta"]["reason"] == "no_known_terms"
    assert out["meta"]["unknown_terms"] == ["tag_yang_tidak_ada"]


def test_mixed_known_and_unknown_still_returns_results(engine):
    out = engine.recommend(["Action"], ["Horror", "Tag Yang Tidak Ada"], "")
    assert out["results"] and out["meta"]["unknown_terms"] == ["tag_yang_tidak_ada"]


def test_response_is_json_serialisable_and_has_fields_react_needs(engine):
    out = engine.recommend(["Simulation"], ["Cozy"], "garden")
    json.dumps(out)  # tidak boleh error (NaN, numpy int, dll)
    item = out["results"][0]
    for key in ("id", "appId", "title", "genres", "tags", "allTags", "description", "developer", "owners",
                "ownersNum", "headerImage", "similarity", "reviews", "year", "label", "positivePct"):
        assert key in item, key
    assert item["label"] == "PALING MIRIP"
    assert "<" not in item["description"]
    assert 0 <= item["similarity"] <= 100


def test_quality_and_popularity_break_ties():
    # Dua game identik; yang kualitas & popularitasnya lebih tinggi harus lebih atas.
    base = dict(genres="Action", tags="Horror", about="haunted house ghosts")
    df = pd.DataFrame(
        [
            dict(app_id=1, name="Low", **base, positive=5, negative=95, owners_mid=1000),
            dict(app_id=2, name="High", **base, positive=9500, negative=500, owners_mid=5_000_000),
            dict(app_id=3, name="Other", genres="Strategy", tags="Tactics", about="squad battles",
                 positive=100, negative=10, owners_mid=1000),
        ]
    )
    eng = Engine(df, Settings(min_df=1))
    res = eng.recommend(["Action"], ["Horror"], "haunted house")["results"]
    assert [r["title"] for r in res[:2]] == ["High", "Low"]


def test_similarity_dominates_over_quality(engine):
    # Game kluster lain sebagus apa pun tidak boleh mengalahkan game yang relevan.
    res = engine.recommend(["Strategy"], ["Turn-Based Tactics"], "turn based battles", top_k=5)["results"]
    assert all(r["title"].startswith("Tactics") for r in res)


def test_works_when_soup_column_provided_from_colab():
    df = make_df(per_cluster=5)
    df["soup"] = [build_soup(t, g, "", a) for t, g, a in zip(df.tags, df.genres, df.about)]
    eng = Engine(df.drop(columns=["tags", "about"]), Settings(min_df=1))
    assert eng.soup_source == "kolom soup"
    assert eng.recommend(["Action"], ["Horror"], "")["results"]


def test_works_with_colab_style_column_names():
    df = make_df(per_cluster=5).rename(
        columns={"app_id": "AppID", "name": "Name", "release_date": "Release date", "about": "About the game",
                 "header_image": "Header image", "owners": "Estimated owners", "developers": "Developers"}
    )
    out = Engine(df, Settings(min_df=1)).recommend(["Simulation"], ["Cozy"], "garden")
    assert out["results"][0]["title"].startswith("Cozy")
    assert out["results"][0]["releaseYear"] is not None


def test_tags_as_python_lists_are_supported():
    df = make_df(per_cluster=5)
    df["tags"] = df["tags"].apply(lambda s: [t.strip() for t in s.split(",")])
    df["genres"] = df["genres"].apply(lambda s: [t.strip() for t in s.split(",")])
    res = Engine(df, Settings(min_df=1)).recommend(["Action"], ["Horror"], "")["results"]
    assert res[0]["title"].startswith("Horror") and isinstance(res[0]["tags"], list)


def test_missing_optional_columns_do_not_crash():
    df = pd.DataFrame({"name": ["A", "B"], "soup": ["horror ghost house", "farm garden cozy"]})
    out = Engine(df, Settings(min_df=1)).recommend([], ["Horror"], "ghost")
    assert out["results"][0]["title"] == "A"
    assert out["results"][0]["reviews"] == "Belum ada data ulasan"


def test_rows_with_empty_soup_are_dropped():
    df = pd.DataFrame({"name": ["A", "B", "C"], "soup": ["horror ghost", "", "farm garden"]})
    assert Engine(df, Settings(min_df=1)).info()["rows"] == 2


def test_top_k_is_respected(engine):
    assert len(engine.recommend(["Action"], ["Horror"], "", top_k=3)["results"]) == 3


# ---------------------------------------------------------------- format
def test_owners_label():
    assert owners_label("20000 - 50000", None) == "20–50 rb"
    assert owners_label("0 - 20000", None) == "0–20 rb"
    assert owners_label("500000 - 1000000", None) == "500 rb–1 jt"
    assert owners_label("1000000 - 2000000", None) == "1–2 jt"
    assert owners_label(None, 35000) == "±35 rb"
    assert owners_label(float("nan"), float("nan")) == "-"


# ---------------------------------------------------------------- katalog
def test_catalog_filters_by_genre_and_tag(engine):
    cat = engine.catalog
    out = cat.query(genre="Strategy", page_size=60)
    assert out["total"] == 12 and all(i["title"].startswith("Tactics") for i in out["items"])
    out = cat.query(tag="Co-op", page_size=60)
    assert out["total"] == 12 and all(i["title"].startswith("Shooter") for i in out["items"])
    out = cat.query(genre="Action", tag="Horror", page_size=60)
    assert out["total"] == 12 and all(i["title"].startswith("Horror") for i in out["items"])
    assert cat.query(genre="Tidak Ada")["total"] == 0


def test_catalog_name_search_is_case_insensitive(engine):
    assert engine.catalog.query(q="cozy GAME 1")["total"] == 3   # Cozy Game 1, 10, 11
    assert engine.catalog.query(q="zzz")["items"] == []


def test_catalog_pagination(engine):
    cat = engine.catalog
    p1, p2 = cat.query(page=1, page_size=20), cat.query(page=2, page_size=20)
    assert p1["total"] == 48 and p1["pages"] == 3 and len(p1["items"]) == 20
    assert not {i["id"] for i in p1["items"]} & {i["id"] for i in p2["items"]}
    last = cat.query(page=3, page_size=20)
    assert len(last["items"]) == 8
    assert cat.query(page=99, page_size=20)["page"] == 3      # halaman berlebih dijepit


def test_catalog_sorting(engine):
    cat = engine.catalog
    owners = [i["ownersNum"] for i in cat.query(sort="popular", page_size=60)["items"]]
    assert owners == sorted(owners, reverse=True)
    names = [i["title"] for i in cat.query(sort="name", page_size=60)["items"]]
    assert names == sorted(names, key=str.lower)
    years = [i["year"] for i in cat.query(sort="newest", page_size=60)["items"]]
    assert years == sorted(years, reverse=True)
    ratings = [i["positivePct"] for i in cat.query(sort="rating", page_size=60)["items"]]
    assert ratings[0] >= ratings[-1]
    assert cat.query(sort="ngawur")["total"] == 48              # sort tidak dikenal -> popular


def test_catalog_item_has_no_similarity_fields_and_is_json_safe(engine):
    item = engine.catalog.query()["items"][0]
    json.dumps(item)
    assert not {"similarity", "rank", "label", "finalScore"} & set(item)
    assert item["headerImage"].startswith("https://") and item["developer"] == "Studio X"


def test_facets_counts_and_labels(engine):
    f = engine.catalog.facets()
    genres = {g["value"]: g for g in f["genres"]}
    assert genres["action"]["count"] == 24 and genres["action"]["label"] == "Action"
    assert genres["strategy"]["count"] == 12
    tags = {t["value"]: t for t in f["tags"]}
    assert tags["co_op"]["label"] == "Co-op"                    # label asli untuk ditampilkan
    assert f["genres"][0]["count"] >= f["genres"][-1]["count"]


def test_stats_for_dashboard(engine, monkeypatch):
    monkeypatch.delenv("DASHBOARD_EXCLUDE_GENRES", raising=False)
    st = engine.catalog.stats()
    assert st["total_games"] == 48
    assert st["total_owners"] == pytest.approx(engine.df["_owners_mid"].sum())
    assert st["genres"][0]["percent"] == 100.0
    assert st["top_genre"]["name"] == st["genres"][0]["name"]
    owners = [g["owners"] for g in st["genres"]]
    assert owners == sorted(owners, reverse=True)
    # satu game bisa masuk dua genre -> jumlah per genre boleh melebihi total unik
    assert sum(owners) > st["total_owners"]


def test_stats_excludes_configured_genres():
    df = make_df(per_cluster=4)
    import os
    os.environ["DASHBOARD_EXCLUDE_GENRES"] = "casual"
    try:
        names = [g["token"] for g in Engine(df, Settings(min_df=1)).catalog.stats()["genres"]]
    finally:
        del os.environ["DASHBOARD_EXCLUDE_GENRES"]
    assert "casual" not in names and "action" in names


def test_catalog_without_genre_columns():
    df = pd.DataFrame({"name": ["A", "B"], "soup": ["horror ghost", "farm garden"], "app_id": [1, 2]})
    eng = Engine(df, Settings(min_df=1))
    assert eng.catalog.facets() == {"genres": [], "tags": []}
    assert eng.catalog.query(genre="Action")["total"] == 0
    assert eng.catalog.query()["total"] == 2
    with pytest.raises(LookupError):
        eng.catalog.stats()


def test_owners_mid_is_parsed_from_range_when_column_missing():
    df = make_df(per_cluster=3).drop(columns=["owners_mid"])
    eng = Engine(df, Settings(min_df=1))
    assert eng.df["_owners_mid"].notna().all()
    assert eng.recommend(["Action"], ["Horror"], "")["results"][0]["ownersNum"] > 0
