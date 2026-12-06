import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { Icon } from '../Icons';
import { GENRES, TAGS } from '../../constants/data';
import { DATASET_TABLE, fetchColumns, fetchDatasetPage } from '../../lib/datasetGames';

const ART_CLASSES = ['catalog-art-one', 'catalog-art-two', 'catalog-art-three', 'catalog-art-four', 'catalog-art-five', 'catalog-art-six'];
const ART_ICONS = ['box', 'flame', 'compass', 'layers', 'shield', 'puzzle', 'ghost', 'coffee'];

const slugify = (value) => String(value).trim().toLowerCase().replace(/\s+/g, '-');

const formatOwners = (count) => {
  if (count >= 1000000) {
    return `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(count / 1000000)} jt`;
  }
  if (count >= 1000) {
    return `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(count / 1000)} rb`;
  }
  return String(count);
};

const PAGE_SIZE = 24;

// Kartu katalog dari satu baris dataset yang sudah dinormalisasi
const toCard = (g, idx) => {
  const genreLabel = g.genres[0];
  return {
    id: g.id ?? `${g.name}-${idx}`,
    appId: g.appId,
    source: 'library',
    title: g.name,
    name: g.name,
    genre: slugify(genreLabel),
    genreLabel,
    genres: g.genres,
    tags: g.tags.map(slugify),
    tagLabels: g.tags.slice(0, 6),
    price: g.price === 0 ? 'Gratis' : `$${g.price.toFixed(2)}`,
    owners: g.owners,
    year: g.year,
    release_date: g.release_date,
    developer: g.developer,
    artClass: ART_CLASSES[idx % ART_CLASSES.length],
    artIcon: ART_ICONS[idx % ART_ICONS.length],
    artText: g.name.toUpperCase().slice(0, 15),
    description: g.description
      ? g.description.length > 160 ? `${g.description.slice(0, 160)}…` : g.description
      : 'Tidak ada deskripsi.',
  };
};

export function LibraryView() {
  const { navigateTo } = useApp();

  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('all');
  const [selectedTag, setSelectedTag] = useState('all');

  const [cols, setCols] = useState(null);
  const [games, setGames] = useState([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [isEmptyTable, setIsEmptyTable] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const requestRef = useRef(0);

  // Tunda pencarian 350 ms agar tidak query setiap ketikan
  useEffect(() => {
    const t = setTimeout(() => setSearchQuery(searchInput.trim()), 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Deteksi kolom tabel dataset sekali saja
  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError('');
    fetchColumns()
      .then(({ cols: detected, empty }) => {
        if (cancelled) return;
        if (empty) {
          setIsEmptyTable(true);
          setIsLoading(false);
          return;
        }
        setIsEmptyTable(false);
        setCols(detected);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error(`Gagal membaca tabel ${DATASET_TABLE}:`, err);
        setError(err.message || 'Gagal memuat dataset dari database.');
        setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  // Muat halaman data; halaman 0 = hasil baru, halaman >0 = tambahan
  useEffect(() => {
    if (!cols) return;
    const requestId = ++requestRef.current;
    setIsLoading(true);
    setError('');
    fetchDatasetPage({
      cols,
      page,
      pageSize: PAGE_SIZE,
      search: searchQuery,
      genre: selectedGenre === 'all' ? '' : selectedGenre,
      tag: selectedTag === 'all' ? '' : selectedTag,
    })
      .then(({ rows, hasMore: more }) => {
        if (requestId !== requestRef.current) return;
        setGames((prev) => (page === 0 ? rows : [...prev, ...rows]));
        setHasMore(more);
      })
      .catch((err) => {
        if (requestId !== requestRef.current) return;
        console.error(`Gagal memuat ${DATASET_TABLE}:`, err);
        setError(err.message || 'Gagal memuat dataset dari database.');
      })
      .finally(() => {
        if (requestId === requestRef.current) setIsLoading(false);
      });
  }, [cols, page, searchQuery, selectedGenre, selectedTag]);

  // Ganti pencarian/filter -> kembali ke halaman pertama
  const resetPage = () => setPage(0);

  const filteredGames = useMemo(() => games.map(toCard), [games]);

  const handleShowDetail = (game) => {
    navigateTo('detail', { game, source: 'library' });
  };

  const renderBody = () => {
    if (isLoading && filteredGames.length === 0) {
      return (
        <p className="catalog-empty" role="status" aria-live="polite">
          Memuat dataset game dari database...
        </p>
      );
    }

    if (error && filteredGames.length === 0) {
      return (
        <div className="catalog-empty" role="alert">
          <p>Gagal memuat dataset: {error}</p>
          <button
            type="button"
            className="detail-button"
            onClick={() => {
              setCols(null);
              setPage(0);
              setReloadKey((k) => k + 1);
            }}
          >
            Coba lagi
          </button>
        </div>
      );
    }

    if (isEmptyTable) {
      return <p className="catalog-empty">Tabel dataset masih kosong.</p>;
    }

    if (filteredGames.length === 0) {
      return (
        <p className="catalog-empty" id="catalog-empty">
          Tidak ada game yang cocok dengan pencarian atau filter. Coba kata kunci lain.
        </p>
      );
    }

    return (
      <div className="catalog-grid" id="catalog-grid" aria-label="Daftar game">
        {filteredGames.map((game) => (
          <article
            key={game.id}
            className="catalog-card"
            data-genre={game.genre}
            data-tags={game.tags.join(' ')}
          >
            <div className={`catalog-art ${game.artClass}`}>
              <span aria-hidden="true">
                <Icon name={game.artIcon} width="1em" height="1em" />
              </span>
              <small style={{ whiteSpace: 'pre-line' }}>{game.artText}</small>
              <span className="catalog-genre">{game.genreLabel}</span>
            </div>

            <div className="catalog-copy">
              <div className="catalog-title">
                <h3>{game.title}</h3>
                <span className="catalog-price">{game.price}</span>
              </div>

              <p>{game.description}</p>

              <div className="catalog-tags">
                {game.tagLabels.map((tag) => (
                  <span key={tag}>{tag}</span>
                ))}
              </div>

              <div className="catalog-meta">
                <span>
                  <i>
                    <Icon name="users" />
                  </i>{' '}
                  <span className="owner-count" data-owner-count={game.owners}>
                    {formatOwners(game.owners)}
                  </span>{' '}
                  pemilik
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
    );
  };

  const loadMore = (
    <>
      {error && filteredGames.length > 0 && (
        <p className="catalog-empty" role="alert">Gagal memuat data tambahan: {error}</p>
      )}
      {hasMore && filteredGames.length > 0 && (
        <div style={{ textAlign: 'center', marginTop: '1.5rem' }}>
          <button
            type="button"
            className="detail-button"
            disabled={isLoading}
            onClick={() => setPage((p) => p + 1)}
          >
            {isLoading ? 'Memuat...' : 'Muat lebih banyak'}
          </button>
        </div>
      )}
    </>
  );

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
            onChange={(e) => {
              setSearchInput(e.target.value);
              resetPage();
            }}
            placeholder="Cari nama game..."
            autoComplete="off"
          />
        </label>

        <label className="catalog-filter">
          <span className="sr-only">Saring genre</span>
          <select
            id="catalog-genre-filter"
            value={selectedGenre}
            onChange={(e) => {
              setSelectedGenre(e.target.value);
              resetPage();
            }}
          >
            <option value="all">Semua genre</option>
            {GENRES.map((g) => (
              <option key={g.value} value={g.value}>{g.value}</option>
            ))}
          </select>
        </label>

        <label className="catalog-filter">
          <span className="sr-only">Saring tag</span>
          <select
            id="catalog-tag-filter"
            value={selectedTag}
            onChange={(e) => {
              setSelectedTag(e.target.value);
              resetPage();
            }}
          >
            <option value="all">Semua tag</option>
            {TAGS.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </label>

        <p className="catalog-count" id="catalog-count" aria-live="polite">
          <strong>{filteredGames.length}</strong> game dimuat{hasMore ? '+' : ''}
        </p>
      </div>

      {renderBody()}
      {loadMore}
    </section>
  );
}