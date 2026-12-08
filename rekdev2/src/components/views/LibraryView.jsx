import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { fetchCatalog, fetchFacets, formatPrice } from '../../lib/catalog';
import { Icon } from '../Icons';

const PAGE_SIZE = 24;
const ART_CLASSES = ['catalog-art-one', 'catalog-art-two', 'catalog-art-three', 'catalog-art-four', 'catalog-art-five', 'catalog-art-six'];
const SORT_OPTIONS = [
  { value: 'popular', label: 'Terpopuler' },
  { value: 'rating', label: 'Ulasan terbaik' },
  { value: 'newest', label: 'Terbaru' },
  { value: 'name', label: 'Nama A-Z' }
];

function CatalogArt({ game, index }) {
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = Boolean(game.headerImage) && !imageFailed;
  const firstGenre = (game.genres && game.genres[0]) || '';

  return (
    <div className={`catalog-art ${ART_CLASSES[index % ART_CLASSES.length]}`}>
      {showImage ? (
        <img
          src={game.headerImage}
          alt=""
          loading="lazy"
          onError={() => setImageFailed(true)}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
        />
      ) : (
        <>
          <span aria-hidden="true">
            <Icon name="box" width="1em" height="1em" />
          </span>
          <small>{game.title.toUpperCase().slice(0, 18)}</small>
        </>
      )}
      {firstGenre && <span className="catalog-genre">{firstGenre}</span>}
    </div>
  );
}

export function LibraryView() {
  const { navigateTo } = useApp();

  // Filter (query dikirim ke API setelah jeda ketik 350 ms)
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [genre, setGenre] = useState('');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState('popular');
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);

  // Data dari API
  const [facets, setFacets] = useState({ genres: [], tags: [] });
  const [data, setData] = useState({ items: [], total: 0, pages: 1 });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  // Isi dropdown genre/tag dari data asli (sekali saat halaman dibuka)
  useEffect(() => {
    const controller = new AbortController();
    fetchFacets(controller.signal)
      .then(setFacets)
      .catch(() => {
        /* dropdown tetap kosong; kesalahan koneksi ditampilkan oleh permintaan katalog */
      });
    return () => controller.abort();
  }, []);

  // Jeda ketik, lalu kembali ke halaman 1 (kedua state berubah dalam satu render)
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Ambil katalog setiap filter/halaman berubah; permintaan lama dibatalkan
  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setError('');
    fetchCatalog({ q: query, genre, tag, sort, page, page_size: PAGE_SIZE }, controller.signal)
      .then((res) => {
        setData(res);
        setIsLoading(false);
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setError(err.message || 'Gagal memuat katalog.');
        setIsLoading(false);
      });
    return () => controller.abort();
  }, [query, genre, tag, sort, page, reloadKey]);

  const changeFilter = (setter) => (e) => {
    setter(e.target.value);
    setPage(1);
  };

  const goToPage = (next) => {
    setPage(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleShowDetail = (game) => {
    navigateTo('detail', { game: { ...game, source: 'catalog' }, source: 'library' });
  };

  const totalText = new Intl.NumberFormat('id-ID').format(data.total);

  return (
    <section className="library-view" id="library-view" aria-labelledby="library-title">
      <div className="library-heading">
        <div>
          <span className="step-kicker">KATALOG</span>
          <h2 id="library-title">Jelajahi game</h2>
          <p>Kenali game yang sudah ada dan temukan inspirasi untuk ide berikutnya.</p>
        </div>
      </div>

      <div className="catalog-toolbar">
        <label className="catalog-search" htmlFor="game-search">
          <span aria-hidden="true">
            <Icon name="search" />
          </span>
          <input
            id="game-search"
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Cari nama game..."
            autoComplete="off"
          />
        </label>

        <label className="catalog-filter">
          <span className="sr-only">Saring genre</span>
          <select id="catalog-genre-filter" value={genre} onChange={changeFilter(setGenre)}>
            <option value="">Semua genre</option>
            {facets.genres.map((g) => (
              <option key={g.value} value={g.value}>
                {g.label}
              </option>
            ))}
          </select>
        </label>

        <label className="catalog-filter">
          <span className="sr-only">Saring tag</span>
          <select id="catalog-tag-filter" value={tag} onChange={changeFilter(setTag)}>
            <option value="">Semua tag</option>
            {facets.tags.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>

        <label className="catalog-filter">
          <span className="sr-only">Urutkan</span>
          <select id="catalog-sort" value={sort} onChange={changeFilter(setSort)}>
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>

        <p className="catalog-count" id="catalog-count" aria-live="polite">
          <strong>{totalText}</strong> game
        </p>
      </div>

      {error ? (
        <div className="catalog-empty" role="alert">
          <p>{error}</p>
          <button type="button" className="edit-search-button" onClick={() => setReloadKey((k) => k + 1)}>
            <span>Coba lagi</span>
          </button>
        </div>
      ) : data.items.length > 0 ? (
        <div
          className="catalog-grid"
          id="catalog-grid"
          aria-label="Daftar game"
          aria-busy={isLoading}
          style={{ opacity: isLoading ? 0.55 : 1, transition: 'opacity .15s' }}
        >
          {data.items.map((game, index) => (
            <article key={game.id} className="catalog-card">
              <CatalogArt game={game} index={index} />

              <div className="catalog-copy">
                <div className="catalog-title">
                  <h3>{game.title}</h3>
                  <span className="catalog-price">{formatPrice(game.price)}</span>
                </div>

                <p>{game.description || 'Deskripsi belum tersedia.'}</p>

                <div className="catalog-tags">
                  {(game.tags || []).slice(0, 4).map((t) => (
                    <span key={t}>{t}</span>
                  ))}
                </div>

                <div className="catalog-meta">
                  <span>
                    <i>
                      <Icon name="users" />
                    </i>{' '}
                    <span className="owner-count">{game.owners}</span> pemilik
                  </span>
                  <span>{game.year || '-'}</span>
                </div>

                <button
                  type="button"
                  className="detail-button"
                  onClick={() => handleShowDetail(game)}
                  aria-label={`Lihat detail ${game.title}`}
                >
                  Lihat detail &rarr;
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : isLoading ? (
        <p className="catalog-empty" role="status">
          Memuat katalog…
        </p>
      ) : (
        <p className="catalog-empty" id="catalog-empty">
          Tidak ada game yang cocok. Coba kata kunci, genre, atau tag lain.
        </p>
      )}

      {!error && data.pages > 1 && (
        <nav
          aria-label="Halaman katalog"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, marginTop: 16 }}
        >
          <button
            type="button"
            className="edit-search-button"
            disabled={page <= 1 || isLoading}
            onClick={() => goToPage(page - 1)}
            style={{ opacity: page <= 1 ? 0.4 : 1 }}
          >
            <Icon name="arrow-left" /> <span>Sebelumnya</span>
          </button>
          <span className="catalog-count">
            Halaman <strong>{data.page}</strong> dari {new Intl.NumberFormat('id-ID').format(data.pages)}
          </span>
          <button
            type="button"
            className="edit-search-button"
            disabled={page >= data.pages || isLoading}
            onClick={() => goToPage(page + 1)}
            style={{ opacity: page >= data.pages ? 0.4 : 1 }}
          >
            <span>Berikutnya</span> &rarr;
          </button>
        </nav>
      )}

      <p className="catalog-disclaimer">
        Data berasal dari dataset Steam. Estimasi pemilik berupa rentang, bukan angka penjualan pasti.
      </p>
    </section>
  );
}
