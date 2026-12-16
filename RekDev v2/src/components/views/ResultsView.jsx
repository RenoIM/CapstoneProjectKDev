import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { Icon } from '../Icons';

const SIMILARITY_OPTIONS = [
  { value: 0, label: 'Semua kemiripan' },
  { value: 30, label: '30% ke atas' },
  { value: 50, label: '50% ke atas' },
  { value: 65, label: '65% ke atas' },
  { value: 75, label: '75% ke atas' }
];

const ART_CLASSES = ['game-art-one', 'game-art-two', 'game-art-three'];

function GameCapsule({ game, index }) {
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = Boolean(game.headerImage) && !imageFailed;

  return (
    <div className={`rekdev-card-capsule ${game.artClass || ART_CLASSES[index % ART_CLASSES.length]}`}>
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
          <div className="capsule-icon-wrap">
            <Icon name={game.artIcon || 'sparkle'} width="22px" height="22px" />
          </div>
          <div className="capsule-title-overlay">
            <span>{game.artText ? game.artText.replace('\n', ' ') : game.title}</span>
          </div>
        </>
      )}
    </div>
  );
}

export function ResultsView() {
  const {
    navigateTo,
    searchSummary,
    activeQuery,
    selectedGenres,
    selectedTags,
    description,
    results,
    resultsMeta,
    isLoadingResults,
    resultsError,
    retryRecommendation
  } = useApp();

  const [genreFilter, setGenreFilter] = useState('all');
  const [similarityFilter, setSimilarityFilter] = useState(0);
  const [sortBy, setSortBy] = useState('best');
  const [expandQueryDesc, setExpandQueryDesc] = useState(false);

  // Setiap pencarian baru: kembalikan filter & toggle ringkas ke awal
  useEffect(() => {
    setGenreFilter('all');
    setSimilarityFilter(0);
    setSortBy('best');
    setExpandQueryDesc(false);
  }, [results]);

  const queryGenres = activeQuery?.genres ?? selectedGenres ?? [];
  const queryTags = activeQuery?.tags ?? selectedTags ?? [];
  const queryDescription = (activeQuery?.description ?? description ?? '').trim();
  const hasStructuredQuery = queryGenres.length > 0 || queryTags.length > 0 || Boolean(queryDescription);
  const isLongQueryDesc = queryDescription.length > 180;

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
      return (a.rank || 0) - (b.rank || 0);
    });
  }, [results, genreFilter, similarityFilter, sortBy]);

  const handleShowDetail = (game) => {
    navigateTo('detail', { game, source: 'results' });
  };

  const unknownTerms = resultsMeta?.unknown_terms || [];
  const descTotal = resultsMeta?.description_words_total || 0;
  const descUsed = resultsMeta?.description_words_used || 0;
  const descMostlyIgnored = descTotal >= 3 && descUsed / descTotal < 0.3;

  return (
    <section className="results-view" id="results-view" aria-labelledby="results-title">
      <div className="results-topline">
        <div>
          <span className="step-kicker">HASIL RISET &amp; REKOMENDASI</span>
          <h2 id="results-title">Game yang Sejalan dengan Idemu</h2>
          <p>Referensi judul game Steam dengan karakteristik, genre, dan mekanik serupa untuk validasi pasar.</p>
        </div>

        <button
          type="button"
          className="edit-search-button"
          id="edit-search"
          onClick={() => navigateTo('search')}
        >
          <Icon name="edit" /> <span>Ubah parameter riset</span>
        </button>
      </div>

      <div className="rq-card" id="query-summary-text" aria-label="Parameter pencarian aktif">
        {hasStructuredQuery ? (
          <>
            {(queryGenres.length > 0 || queryTags.length > 0) && (
              <div className="rq-chips-row">
                {queryGenres.length > 0 && (
                  <div className="rq-group">
                    <span className="rq-label">GENRE</span>
                    <div className="rq-chips">
                      {queryGenres.map((genre) => (
                        <span key={genre} className="rq-chip genre">
                          {genre}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {queryGenres.length > 0 && queryTags.length > 0 && (
                  <span className="rq-divider" aria-hidden="true" />
                )}

                {queryTags.length > 0 && (
                  <div className="rq-group">
                    <span className="rq-label">TAG</span>
                    <div className="rq-chips">
                      {queryTags.map((tag) => (
                        <span key={tag} className="rq-chip">
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {queryDescription && (
              <div className={`rq-desc-row ${queryGenres.length > 0 || queryTags.length > 0 ? 'has-top' : ''}`}>
                <span className="rq-label">KONSEP</span>
                <div className="rq-desc-wrap">
                  <p className={`rq-desc-text ${isLongQueryDesc && !expandQueryDesc ? 'clamped' : ''}`}>
                    {queryDescription}
                  </p>
                  {isLongQueryDesc && (
                    <button
                      type="button"
                      className="rq-expand-btn"
                      onClick={() => setExpandQueryDesc((v) => !v)}
                    >
                      {expandQueryDesc ? 'Ringkas' : 'Lihat lengkap'}
                    </button>
                  )}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="rq-desc-row">
            <span className="rq-label">KONSEP</span>
            <p className="rq-desc-text">{searchSummary || 'Belum ada parameter pencarian.'}</p>
          </div>
        )}
      </div>

      {isLoadingResults && (
        <p className="empty-results" role="status">
          Mencari game yang paling mirip dengan idemu…
        </p>
      )}

      {!isLoadingResults && resultsError && (
        <div className="empty-results" role="alert">
          <p style={{ marginBottom: 12 }}>{resultsError}</p>
          <button type="button" className="edit-search-button" onClick={retryRecommendation}>
            <span>Coba lagi</span>
          </button>
        </div>
      )}

      {!isLoadingResults && !resultsError && (
        <>
          {(unknownTerms.length > 0 || descMostlyIgnored) && (
            <div className="results-query-bar" role="note">
              <div className="results-query-meta">
                <span className="results-query-tag">CATATAN PENCARIAN</span>
                <div className="results-query-text">
                  {unknownTerms.length > 0 && (
                    <p style={{ margin: 0 }}>
                      Genre/tag berikut tidak ada di data dan diabaikan: {unknownTerms.join(', ')}.
                    </p>
                  )}
                  {descMostlyIgnored && (
                    <p style={{ margin: unknownTerms.length > 0 ? '4px 0 0' : 0 }}>
                      Sebagian besar kata di deskripsi tidak ikut dihitung karena data game berbahasa Inggris.
                      Tulis deskripsi dalam bahasa Inggris untuk hasil yang lebih akurat.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="results-filter-bar">
            <div className="results-count-badge">
              <strong id="result-count">{filteredAndSortedResults.length}</strong>
              <span>
                game ditemukan sesuai kriteria
                {resultsMeta?.total_games
                  ? ` · dari ${new Intl.NumberFormat('id-ID').format(resultsMeta.total_games)} game`
                  : ''}
              </span>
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
          </div>

          {filteredAndSortedResults.length > 0 ? (
            <div className="rekdev-results-list">
              {filteredAndSortedResults.map((game, index) => {
                const steamUrl = game.appId
                  ? `https://store.steampowered.com/app/${game.appId}`
                  : `https://store.steampowered.com/search/?term=${encodeURIComponent(game.title)}`;

                return (
                  <article
                    key={`${game.id}-${game.rank}`}
                    className="rekdev-result-card"
                    data-genres={(game.genres || []).join(',')}
                    data-score={game.similarity}
                    data-owners={game.ownersNum}
                  >
                    <GameCapsule game={game} index={index} />

                    <div className="rekdev-card-body">
                      <div className="rekdev-card-header">
                        <div>
                          <div className="rekdev-card-subline">
                            <span className="rekdev-genre-lead">
                              {(game.genres || []).length > 0
                                ? game.genres.map((g) => g.charAt(0).toUpperCase() + g.slice(1)).join(' / ')
                                : 'Steam Game'}
                            </span>
                            {game.label && (
                              <>
                                <span className="rekdev-dot-sep">&middot;</span>
                                <span className="rekdev-mode-lead">{game.label}</span>
                              </>
                            )}
                          </div>
                          <h3 className="rekdev-card-title">{game.title}</h3>
                        </div>

                        <div className="rekdev-match-chip" title="Nilai relevansi dengan ide yang dicari">
                          <span className="match-pct">{game.similarity}%</span>
                          <span className="match-label-text">kecocokan</span>
                        </div>
                      </div>

                      <p className="rekdev-card-desc">{game.description || 'Deskripsi belum tersedia.'}</p>

                      <div className="rekdev-card-tags" aria-label="Tag gameplay">
                        {(game.tags || []).map((t) => (
                          <span key={t} className="rekdev-tag-pill">
                            {t}
                          </span>
                        ))}
                      </div>

                      <div className="rekdev-card-footer">
                        <div className="rekdev-metric-group">
                          <div className="rekdev-metric-item">
                            <Icon name="users" width="13px" height="13px" />
                            <span>
                              Estimasi pemilik: <strong>{game.owners}</strong>
                            </span>
                          </div>
                          {game.reviews && (
                            <div className="rekdev-metric-item">
                              <Icon name="star" width="13px" height="13px" />
                              <span>{game.reviews}</span>
                            </div>
                          )}
                        </div>

                        <div className="rekdev-card-actions">
                          <a
                            href={steamUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rekdev-steam-link"
                            title="Buka game ini di Steam Store"
                          >
                            <span>Steam</span>
                            <Icon name="external-link" width="11px" height="11px" />
                          </a>

                          <button
                            type="button"
                            className="rekdev-detail-btn"
                            onClick={() => handleShowDetail(game)}
                            aria-label={`Lihat analisis riset ${game.title}`}
                          >
                            <span>Lihat Detail Riset</span>
                            <Icon name="arrow-right" width="13px" height="13px" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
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
