import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { Icon } from '../Icons';

// Cosine similarity TF-IDF biasanya berada di kisaran 20-60%, bukan 85-90%.
// Ubah angka-angka ini setelah Anda melihat sebaran nilai pada data asli.
const SIMILARITY_OPTIONS = [
  { value: 0, label: 'Semua kemiripan' },
  { value: 20, label: '20% ke atas' },
  { value: 30, label: '30% ke atas' },
  { value: 40, label: '40% ke atas' }
];

const ART_CLASSES = ['game-art-one', 'game-art-two', 'game-art-three'];

function GameArt({ game, index }) {
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = Boolean(game.headerImage) && !imageFailed;

  return (
    <div className={`game-art ${ART_CLASSES[index % ART_CLASSES.length]}`}>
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
          <span>
            <Icon name="sparkle" width="1em" height="1em" />
          </span>
          <small>{game.title}</small>
        </>
      )}
    </div>
  );
}

export function ResultsView() {
  const {
    navigateTo,
    searchSummary,
    results,
    resultsMeta,
    isLoadingResults,
    resultsError,
    retryRecommendation
  } = useApp();

  const [genreFilter, setGenreFilter] = useState('all');
  const [similarityFilter, setSimilarityFilter] = useState(0);
  const [sortBy, setSortBy] = useState('best');

  // Setiap pencarian baru: kembalikan filter ke awal
  useEffect(() => {
    setGenreFilter('all');
    setSimilarityFilter(0);
    setSortBy('best');
  }, [results]);

  const genreOptions = useMemo(() => {
    const seen = new Map();
    results.forEach((game) =>
      (game.genres || []).forEach((g) => {
        if (!seen.has(g.toLowerCase())) seen.set(g.toLowerCase(), g);
      })
    );
    return Array.from(seen.values()).sort();
  }, [results]);

  const filteredAndSortedResults = useMemo(() => {
    const list = results.filter((game) => {
      const matchesGenre =
        genreFilter === 'all' ||
        (game.genres || []).some((g) => g.toLowerCase() === genreFilter.toLowerCase());
      const matchesSimilarity = (game.similarity ?? 0) >= similarityFilter;
      return matchesGenre && matchesSimilarity;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'owners-desc') return (b.ownersNum || 0) - (a.ownersNum || 0);
      if (sortBy === 'owners-asc') return (a.ownersNum || 0) - (b.ownersNum || 0);
      if (sortBy === 'similarity') return (b.similarity || 0) - (a.similarity || 0);
      return (a.rank || 0) - (b.rank || 0); // 'best' = urutan dari API (kemiripan + kualitas + popularitas)
    });
  }, [results, genreFilter, similarityFilter, sortBy]);

  const handleShowDetail = (game) => {
    navigateTo('detail', { game, source: 'results' });
  };

  // Petunjuk untuk pengguna bila sebagian input tidak dikenali oleh model
  const unknownTerms = resultsMeta?.unknown_terms || [];
  const descTotal = resultsMeta?.description_words_total || 0;
  const descUsed = resultsMeta?.description_words_used || 0;
  const descMostlyIgnored = descTotal >= 3 && descUsed / descTotal < 0.3;

  return (
    <section className="results-view" id="results-view" aria-labelledby="results-title">
      <div className="results-topline">
        <div>
          <span className="step-kicker">HASIL PENCARIAN</span>
          <h2 id="results-title">Game yang sejalan dengan idemu</h2>
          <p>Jelajahi game dengan karakteristik serupa sebagai titik awal risetmu.</p>
        </div>
        <button
          type="button"
          className="edit-search-button"
          id="edit-search"
          onClick={() => navigateTo('search')}
        >
          <Icon name="edit" /> <span>Ubah pencarian</span>
        </button>
      </div>

      <div className="query-summary">
        <span className="summary-icon">
          <Icon name="sparkle" />
        </span>
        <div>
          <strong>Ide yang kamu cari</strong>
          <p id="query-summary-text">{searchSummary || '-'}</p>
        </div>
      </div>

      {isLoadingResults && (
        <p className="empty-results" role="status">
          Mencari game yang paling mirip dengan idemu…
        </p>
      )}

      {!isLoadingResults && resultsError && (
        <div className="empty-results" role="alert">
          <p>{resultsError}</p>
          <button type="button" className="edit-search-button" onClick={retryRecommendation}>
            <span>Coba lagi</span>
          </button>
        </div>
      )}

      {!isLoadingResults && !resultsError && (
        <>
          {(unknownTerms.length > 0 || descMostlyIgnored) && (
            <div className="query-summary" role="note">
              <span className="summary-icon">
                <Icon name="alert-triangle" />
              </span>
              <div>
                <strong>Catatan pencarian</strong>
                {unknownTerms.length > 0 && (
                  <p>
                    Genre/tag berikut tidak ada di data dan diabaikan: {unknownTerms.join(', ')}.
                  </p>
                )}
                {descMostlyIgnored && (
                  <p>
                    Sebagian besar kata di deskripsi tidak ikut dihitung karena data game berbahasa Inggris.
                    Tulis deskripsi dalam bahasa Inggris untuk hasil yang lebih akurat.
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="results-toolbar">
            <div>
              <strong id="result-count">{filteredAndSortedResults.length} game ditemukan</strong>
              <span>
                {' '}
                &middot; sesuai filter
                {resultsMeta?.total_games
                  ? ` · dari ${new Intl.NumberFormat('id-ID').format(resultsMeta.total_games)} game`
                  : ''}
              </span>
            </div>
          </div>

          <div className="result-controls" aria-label="Filter dan urutkan hasil">
            <label>
              <span>Genre</span>
              <select
                id="result-genre-filter"
                value={genreFilter}
                onChange={(e) => setGenreFilter(e.target.value)}
              >
                <option value="all">Semua genre</option>
                {genreOptions.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span>Kemiripan minimal</span>
              <select
                id="result-score-filter"
                value={similarityFilter}
                onChange={(e) => setSimilarityFilter(Number(e.target.value))}
              >
                {SIMILARITY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span>Urutkan</span>
              <select id="result-sort" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                <option value="best">Rekomendasi terbaik</option>
                <option value="similarity">Kemiripan tertinggi</option>
                <option value="owners-desc">Pemilik terbanyak</option>
                <option value="owners-asc">Pemilik paling sedikit</option>
              </select>
            </label>
          </div>

          {filteredAndSortedResults.length > 0 ? (
            <div className="game-results">
              {filteredAndSortedResults.map((game, index) => (
                <article
                  key={`${game.id}-${game.rank}`}
                  className="game-result-card"
                  data-genres={(game.genres || []).join(',')}
                  data-score={game.similarity}
                  data-owners={game.ownersNum}
                >
                  <GameArt game={game} index={index} />

                  <div className="game-result-info">
                    <div className="game-result-title">
                      <div>
                        <span className="match-label">
                          {game.label} &middot; {game.similarity}%
                        </span>
                        <h3>{game.title}</h3>
                      </div>
                    </div>

                    <p className="game-description">{game.description || 'Deskripsi belum tersedia.'}</p>

                    <div className="result-tags" aria-label="Ringkasan genre dan tag">
                      <div className="taxonomy-row">
                        <span className="taxonomy-label">GENRE</span>
                        <div className="taxonomy-terms">
                          {(game.genres || []).map((g) => (
                            <span key={g}>{g}</span>
                          ))}
                        </div>
                      </div>
                      <div className="taxonomy-row">
                        <span className="taxonomy-label">TAG</span>
                        <div className="taxonomy-terms">
                          {(game.tags || []).map((t) => (
                            <span key={t}>{t}</span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="game-meta">
                      <span>
                        <Icon name="users" /> <b>{game.owners}</b> estimasi pemilik
                      </span>
                      <span>
                        <Icon name="star" /> {game.reviews}
                      </span>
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
          ) : (
            <p className="empty-results" id="empty-results">
              {results.length === 0
                ? 'Tidak ada game yang cukup mirip. Coba pilih genre atau tag lain, atau tulis deskripsi dalam bahasa Inggris.'
                : 'Tidak ada game yang cocok dengan filter ini. Coba ubah genre atau kemiripan minimal.'}
            </p>
          )}
        </>
      )}
    </section>
  );
}
