"""
Server API rekomendasi RekDev.

Jalankan:   uvicorn main:app --reload --port 8000
Uji di:     http://localhost:8000/docs
"""
import os
import secrets
from contextlib import asynccontextmanager
from typing import List, Optional

from dotenv import load_dotenv

load_dotenv()  # harus sebelum modul lain membaca os.environ

from fastapi import FastAPI, Header, HTTPException  # noqa: E402
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from pydantic import BaseModel, Field  # noqa: E402

from data_source import load_games  # noqa: E402
from recommender import Engine, Settings  # noqa: E402


class State:
    engine: Optional[Engine] = None
    error: Optional[str] = None


state = State()


def build_engine(force_refresh: bool = False) -> Engine:
    df = load_games(force_refresh=force_refresh)
    return Engine(df, Settings.from_env())


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        state.engine = build_engine()
        state.error = None
        print(f"[siap] {state.engine.info()['rows']} game dimuat", flush=True)
    except Exception as exc:  # server tetap hidup agar /health bisa menjelaskan masalahnya
        state.engine = None
        state.error = f"{type(exc).__name__}: {exc}"
        print(f"[GAGAL] {state.error}", flush=True)
    yield


app = FastAPI(title="RekDev Recommender", lifespan=lifespan)

origins = [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


class RecommendRequest(BaseModel):
    genres: List[str] = Field(default_factory=list, max_length=10)
    tags: List[str] = Field(default_factory=list, max_length=10)
    description: str = Field(default="", max_length=1000)
    top_k: int = Field(default=20, ge=1, le=50)


@app.get("/health")
def health():
    if state.engine is None:
        return {"ok": False, "error": state.error or "Model belum dimuat"}
    return {"ok": True, **state.engine.info()}


@app.post("/recommend")
def recommend(body: RecommendRequest):
    if state.engine is None:
        raise HTTPException(status_code=503, detail=state.error or "Model belum siap")
    if not body.genres and not body.tags and len(body.description.strip()) < 3:
        raise HTTPException(status_code=422, detail="Isi minimal satu genre, tag, atau deskripsi.")
    return state.engine.recommend(
        genres=body.genres,
        tags=body.tags,
        description=body.description,
        top_k=body.top_k,
    )


@app.post("/reload")
def reload_data(x_admin_token: Optional[str] = Header(default=None)):
    """Muat ulang data dari Supabase dan latih ulang TF-IDF (mis. setelah admin mengubah data)."""
    expected = os.environ.get("ADMIN_TOKEN", "")
    if not expected:
        raise HTTPException(status_code=403, detail="ADMIN_TOKEN belum diatur di .env, /reload dinonaktifkan.")
    if not x_admin_token or not secrets.compare_digest(x_admin_token, expected):
        raise HTTPException(status_code=401, detail="Token salah.")
    try:
        new_engine = build_engine(force_refresh=True)  # engine lama tetap melayani sampai yang baru siap
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"{type(exc).__name__}: {exc}")
    state.engine, state.error = new_engine, None
    return {"ok": True, "rows": new_engine.info()["rows"]}
