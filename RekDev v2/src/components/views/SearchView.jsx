import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { GENRES, TAGS, EXAMPLE_IDEAS } from '../../constants/data';
import { fetchCatalog, fetchFacets, formatCompact } from '../../lib/catalog';
import { Icon } from '../Icons';
import { supabase } from '../../lib/supabase';

const GENRE_LIMIT = 6;
const TAG_LIMIT = 6;
const MAX_GENRES = 5;
const MAX_TAGS = 5;
const MAX_DESC_LENGTH = 1000;
const POPULAR_FETCH_COUNT = 9;
const POPULAR_SLIDE_SIZE = 3;
const POPULAR_SLIDE_INTERVAL_MS = 10000;

const PRESET_DOTS = {
  cozy: '#9cd856',
  mystery: '#aa99ff',
  tactics: '#e3a569'
};

function CatalogPreviewThumb({ game }) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [game?.headerImage]);

  const showImage = Boolean(game?.headerImage) && !imageFailed;

  return (
    <div className="catalog-strip-thumb">
      {showImage ? (
        <img
          src={game.headerImage}
          alt={game.title}
          loading="lazy"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <Icon name="box" width="20px" height="20px" />
      )}
      {game?.positivePct !== null && game?.positivePct !== undefined && (
        <span className="catalog-strip-rating">{Math.round(game.positivePct)}% positif</span>
      )}
    </div>
  );
}

export function SearchView() {
  const {
    navigateTo,
    selectedGenres,
    setSelectedGenres,
    selectedTags,
    setSelectedTags,
    description,
    setDescription,
    setSearchSummary,
    runRecommendation,
    userEmail,
    addSearchHistory,
    saveConcept,
    isSavingConcept,
    setActiveMarketConcept
  } = useApp();

  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [activeExample, setActiveExample] = useState(null);
  const [showAllGenres, setShowAllGenres] = useState(false);
  const [showAllTags, setShowAllTags] = useState(false);
  const [tagQuery, setTagQuery] = useState('');
  const [facets, setFacets] = useState({ genres: [], tags: [] });
  const [isSaveConceptOpen, setIsSaveConceptOpen] = useState(false);
  const [conceptTitleInput, setConceptTitleInput] = useState('');
  const [conceptSaveStatus, setConceptSaveStatus] = useState({ type: '', text: '' });
  const [popularSlide, setPopularSlide] = useState(0);
  const [isStripPaused, setIsStripPaused] = useState(false);
  const [previewState, setPreviewState] = useState({
    items: [],
    total: 0,
    isLoading: true,
    hasError: false
  });

  useEffect(() => {
    const controller = new AbortController();

    fetchFacets(controller.signal)
      .then((res) => {
        if (controller.signal.aborted || !res) return;
        setFacets({
          genres: Array.isArray(res.genres) ? res.genres : [],
          tags: Array.isArray(res.tags) ? res.tags : []
        });
      })
      .catch(() => {
        /* fallback tetap memakai daftar statis GENRES & TAGS */
      });

    fetchCatalog({ sort: 'popular', page: 1, page_size: POPULAR_FETCH_COUNT }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        const items = Array.isArray(res?.items) ? res.items.slice(0, POPULAR_FETCH_COUNT) : [];
        setPreviewState({
          items,
          total: Number(res?.total) || items.length,
          isLoading: false,
          hasError: false
        });
        setPopularSlide(0);
      })
      .catch((err) => {
        if (controller.signal.aborted || err.name === 'AbortError') return;
        setPreviewState({
          items: [],
          total: 0,
          isLoading: false,
          hasError: true
        });
      });

    return () => controller.abort();
  }, []);

  const allGenres = useMemo(() => {
    const seen = new Set(GENRES.map((g) => g.value.toLowerCase()));
    const extra = (facets.genres || [])
      .filter((g) => g?.label && !seen.has(g.label.toLowerCase()))
      .slice(0, 12)
      .map((g) => ({ value: g.label }));
    return [...GENRES, ...extra];
  }, [facets.genres]);

  const allTags = useMemo(() => {
    const seen = new Set(TAGS.map((t) => t.toLowerCase()));
    const extra = (facets.tags || [])
      .map((t) => t?.label)
      .filter((label) => label && !seen.has(label.toLowerCase()));
    return [...TAGS, ...extra];
  }, [facets.tags]);

  const popularSlides = useMemo(() => {
    const items = previewState.items || [];
    const chunks = [];
    for (let i = 0; i < items.length; i += POPULAR_SLIDE_SIZE) {
      chunks.push(items.slice(i, i + POPULAR_SLIDE_SIZE));
    }
    return chunks;
  }, [previewState.items]);

  useEffect(() => {
    if (popularSlides.length <= 1 || isStripPaused) return undefined;
    const timer = setInterval(() => {
      setPopularSlide((prev) => (prev + 1) % popularSlides.length);
    }, POPULAR_SLIDE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [popularSlides.length, isStripPaused]);

  const activeSlideIndex = popularSlides.length > 0 ? popularSlide % popularSlides.length : 0;

  const visibleGenres = showAllGenres
    ? allGenres
    : allGenres.filter((g, i) => i < GENRE_LIMIT || selectedGenres.includes(g.value));

  const filteredTags = allTags.filter((t) =>
    t.toLowerCase().includes(tagQuery.trim().toLowerCase())
  );

  const visibleTags = showAllTags || tagQuery.trim()
    ? filteredTags
    : filteredTags.filter((t, i) => i < TAG_LIMIT || selectedTags.includes(t));

  const toggleGenre = (genre) => {
    setSelectedGenres((prev) => {
      if (prev.includes(genre)) return prev.filter((g) => g !== genre);
      if (prev.length >= MAX_GENRES) return prev;
      return [...prev, genre];
    });
  };

  const toggleTag = (tag) => {
    setSelectedTags((prev) => {
      if (prev.includes(tag)) return prev.filter((t) => t !== tag);
      if (prev.length >= MAX_TAGS) return prev;
      return [...prev, tag];
    });
  };

  const isMatchingExample = (key) => {
    const example = EXAMPLE_IDEAS[key];
    if (!example) return false;
    const sameGenres =
      example.genres.length === selectedGenres.length &&
      example.genres.every((g) => selectedGenres.includes(g));
    const sameTags =
      example.tags.length === selectedTags.length &&
      example.tags.every((t) => selectedTags.includes(t));
    const sameDesc = description.trim() === example.description.trim();
    return sameGenres && sameTags && sameDesc;
  };

  const handleToggleExample = (key) => {
    const isCurrentlyActive = activeExample === key || isMatchingExample(key);

    if (isCurrentlyActive) {
      setSelectedGenres([]);
      setSelectedTags([]);
      setDescription('');
      setActiveExample(null);
      return;
    }

    const example = EXAMPLE_IDEAS[key];
    if (!example) return;

    setSelectedGenres([...example.genres]);
    setSelectedTags([...example.tags]);
    setDescription(example.description);
    setActiveExample(key);
  };

  const handleResetForm = () => {
    setSelectedGenres([]);
    setSelectedTags([]);
    setDescription('');
    setActiveExample(null);
    setHasAttemptedSubmit(false);
    setIsSaveConceptOpen(false);
    setConceptTitleInput('');
    setConceptSaveStatus({ type: '', text: '' });
  };

  const handleSaveConceptClick = async () => {
    if (!hasAnyInput) return;
    if (!isSaveConceptOpen) {
      setConceptSaveStatus({ type: '', text: '' });
      setIsSaveConceptOpen(true);
      return;
    }

    const res = await saveConcept({
      title: conceptTitleInput,
      genres: selectedGenres,
      tags: selectedTags,
      description: description.trim()
    });

    if (!res.success) {
      setConceptSaveStatus({ type: 'error', text: res.error || 'Gagal menyimpan konsep.' });
      return;
    }

    setIsSaveConceptOpen(false);
    setConceptTitleInput('');
    setConceptSaveStatus({
      type: 'success',
      text: `Konsep "${res.concept.title}" disimpan. Siap dianalisis di Analisis Pasar.`
    });
  };

  const isGenreValid = selectedGenres.length > 0;
  const isTagValid = selectedTags.length > 0;
  const trimmedLength = description.trim().length;
  const isDescriptionValid = trimmedLength >= 20;

  const handleSubmit = (e) => {
    e.preventDefault();
    setHasAttemptedSubmit(true);

    if (!isGenreValid || !isTagValid || !isDescriptionValid) {
      if (!isGenreValid) {
        document.getElementById('genre-options')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (!isTagValid) {
        document.getElementById('tag-options')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        const descEl = document.getElementById('description');
        descEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        descEl?.focus();
      }
      return;
    }

    setSearchSummary(
      `${selectedGenres.join(', ')} · ${selectedTags.join(', ')} — "${description.trim()}"`
    );

    if (addSearchHistory) {
      addSearchHistory({
        genres: selectedGenres,
        tags: selectedTags,
        description: description.trim()
      });
    }

    try {
      supabase
        .from('search_history')
        .insert([
          {
            user_email: userEmail || 'developer@rekdev.id',
            genres: selectedGenres,
            tags: selectedTags,
            description: description.trim()
          }
        ])
        .then(() => { });
    } catch (err) {
      console.warn('Gagal mencatat riwayat riset ke Supabase:', err);
    }

    setActiveMarketConcept({
      id: 'search-draft',
      title: 'Konsep dari Cari Game',
      genres: [...selectedGenres],
      tags: [...selectedTags],
      description: description.trim()
    });

    runRecommendation({
      genres: selectedGenres,
      tags: selectedTags,
      description: description.trim()
    });

    navigateTo('results');
  };

  const length = description.length;
  const remaining = Math.max(20 - trimmedLength, 0);
  const charCountState = remaining > 0 ? 'minimum' : length >= MAX_DESC_LENGTH - 50 ? 'limit' : 'ready';
  const charCountText =
    remaining > 0 ? `${length} / ${MAX_DESC_LENGTH} · min 20` : `${length} / ${MAX_DESC_LENGTH}`;
  const meterPercent = Math.min(100, Math.round((length / MAX_DESC_LENGTH) * 100));
  const hasAnyInput = selectedGenres.length > 0 || selectedTags.length > 0 || description.trim().length > 0;

  return (
    <section className="search-stage" id="search">
      <header className="v3-header">
        <div className="v3-heading">
          <h1>
            Cari game <em>serupa</em>
          </h1>
          <p>Padukan genre, tag, dan deskripsi untuk memetakan game Steam yang sejalan.</p>
        </div>

        <div className="preset-strip" role="group" aria-label="Preset ide cepat">
          {Object.entries(EXAMPLE_IDEAS).map(([key, item]) => {
            const isActive = activeExample === key || isMatchingExample(key);
            return (
              <button
                key={key}
                type="button"
                className={`preset-pill ${isActive ? 'active' : ''}`}
                onClick={() => handleToggleExample(key)}
                aria-pressed={isActive}
                title={isActive ? 'Klik lagi untuk mengosongkan' : `Isi preset ${item.title}`}
              >
                <span
                  className="preset-dot"
                  style={{ background: PRESET_DOTS[key] || '#c7f36b' }}
                  aria-hidden="true"
                ></span>
                <span>{item.title}</span>
              </button>
            );
          })}
        </div>
      </header>

      <form id="idea-form" className="v3-console" onSubmit={handleSubmit} noValidate>
        <div className="v3-grid">
          <div className="v3-cell">
            <div className="v3-cell-head">
              <span className="v3-cell-label">
                GENRE <span className="asterisk">*</span>
              </span>
              <span className={`v3-counter ${isGenreValid ? 'ok' : ''}`} id="genre-count">
                {selectedGenres.length} / {MAX_GENRES}
              </span>
            </div>

            <div
              className={`chip-list ${showAllGenres ? 'expanded' : ''}`}
              id="genre-options"
              role="group"
              aria-label="Pilih genre utama"
              aria-invalid={hasAttemptedSubmit && !isGenreValid}
            >
              {visibleGenres.map((genre) => {
                const isSelected = selectedGenres.includes(genre.value);
                return (
                  <button
                    key={genre.value}
                    type="button"
                    className={`choice-chip ${isSelected ? 'selected' : ''}`}
                    onClick={() => toggleGenre(genre.value)}
                    aria-pressed={isSelected}
                  >
                    {genre.value}
                  </button>
                );
              })}
            </div>

            <div className="v3-cell-foot">
              {allGenres.length > GENRE_LIMIT && (
                <button
                  type="button"
                  className="chip-toggle"
                  onClick={() => setShowAllGenres((v) => !v)}
                >
                  {showAllGenres ? 'Ringkas' : `Semua (${allGenres.length})`}
                </button>
              )}
              {hasAttemptedSubmit && !isGenreValid && (
                <span className="field-error" id="genre-error" role="alert">
                  Pilih min. 1 genre
                </span>
              )}
            </div>
          </div>

          <div className="v3-cell">
            <div className="v3-cell-head">
              <span className="v3-cell-label">
                TAG GAMEPLAY <span className="asterisk">*</span>
              </span>
              <div className="v3-head-tools">
                <input
                  type="search"
                  className="v3-tag-search"
                  placeholder="Cari tag..."
                  value={tagQuery}
                  onChange={(e) => setTagQuery(e.target.value)}
                  aria-label="Cari tag gameplay"
                />
                <span className={`v3-counter ${isTagValid ? 'ok' : ''}`} id="tag-count">
                  {selectedTags.length} / {MAX_TAGS}
                </span>
              </div>
            </div>

            <div
              className={`chip-list tag-list ${showAllTags || tagQuery.trim() ? 'expanded' : ''}`}
              id="tag-options"
              role="group"
              aria-label="Pilih tag gameplay"
              aria-invalid={hasAttemptedSubmit && !isTagValid}
            >
              {visibleTags.map((tag) => {
                const isSelected = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    className={`choice-chip ${isSelected ? 'selected' : ''}`}
                    onClick={() => toggleTag(tag)}
                    aria-pressed={isSelected}
                  >
                    {tag}
                  </button>
                );
              })}
              {visibleTags.length === 0 && (
                <span className="field-hint" style={{ margin: 0 }}>Tag tidak ditemukan</span>
              )}
            </div>

            <div className="v3-cell-foot">
              {!tagQuery.trim() && allTags.length > TAG_LIMIT && (
                <button
                  type="button"
                  className="chip-toggle"
                  onClick={() => setShowAllTags((v) => !v)}
                >
                  {showAllTags ? 'Ringkas' : `Semua (${allTags.length})`}
                </button>
              )}
              {hasAttemptedSubmit && !isTagValid && (
                <span className="field-error" id="tag-error" role="alert">
                  Pilih min. 1 tag
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="v3-desc-cell">
          <div className="v3-cell-head">
            <label htmlFor="description" className="v3-cell-label">
              KONSEP IDE <span className="asterisk">*</span>
            </label>
            <span
              className="selection-count character-count"
              id="char-count"
              aria-live="polite"
              aria-atomic="true"
              data-state={charCountState}
            >
              {charCountText}
            </span>
          </div>

          <div className={`textarea-wrap ${hasAttemptedSubmit && !isDescriptionValid ? 'invalid' : ''}`}>
            <textarea
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              minLength={20}
              maxLength={MAX_DESC_LENGTH}
              aria-describedby="char-count description-error"
              aria-invalid={hasAttemptedSubmit && !isDescriptionValid}
              placeholder="Tulis mekanik utama & keunikan game (bahasa Inggris disarankan)..."
              rows={4}
            />
          </div>

          <div className="desc-meter" aria-hidden="true">
            <span
              className={`desc-meter-fill ${isDescriptionValid ? 'ready' : ''}`}
              style={{ width: `${meterPercent}%` }}
            ></span>
          </div>

          {hasAttemptedSubmit && !isDescriptionValid && (
            <div className="field-error" id="description-error" role="alert">
              {description.trim() ? 'Deskripsi minimal 20 karakter.' : 'Isi konsep idemu terlebih dahulu.'}
            </div>
          )}
        </div>

        <div className="v3-footer">
          <div className="v3-status-pills" aria-label="Status kelengkapan">
            <span className={`v3-status-pill ${isGenreValid ? 'done' : ''}`}>
              {isGenreValid && <Icon name="check" width="11px" height="11px" />}
              <span>Genre</span>
            </span>
            <span className={`v3-status-pill ${isTagValid ? 'done' : ''}`}>
              {isTagValid && <Icon name="check" width="11px" height="11px" />}
              <span>Tag</span>
            </span>
            <span className={`v3-status-pill ${isDescriptionValid ? 'done' : ''}`}>
              {isDescriptionValid && <Icon name="check" width="11px" height="11px" />}
              <span>20+ kar.</span>
            </span>
          </div>

          <div className="v3-footer-actions">
            {hasAnyInput && (
              <>
                <button type="button" className="reset-form-btn" onClick={handleResetForm}>
                  Reset
                </button>
                <button
                  type="button"
                  className="save-concept-btn"
                  onClick={handleSaveConceptClick}
                  disabled={isSavingConcept}
                  title="Simpan genre, tag, dan deskripsi sebagai konsep untuk Analisis Pasar"
                >
                  <Icon name="bookmark" width="12px" height="12px" />
                  <span>{isSaveConceptOpen ? 'Simpan Sekarang' : 'Simpan Konsep'}</span>
                </button>
              </>
            )}
            <button className="submit-button" type="submit">
              <span>Temukan game serupa</span>
              <span className="button-arrow">
                <Icon name="arrow-right" />
              </span>
            </button>
          </div>
        </div>

        {isSaveConceptOpen && (
          <div className="v3-save-concept-bar" role="region" aria-label="Simpan konsep ide">
            <input
              type="text"
              className="v3-concept-title-input"
              value={conceptTitleInput}
              onChange={(e) => setConceptTitleInput(e.target.value)}
              placeholder="Nama konsep (opsional, mis. Shooter Taktis Co-op)..."
              maxLength={80}
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="reset-form-btn"
                onClick={() => {
                  setIsSaveConceptOpen(false);
                  setConceptTitleInput('');
                }}
              >
                Batal
              </button>
              <button
                type="button"
                className="save-concept-confirm-btn"
                onClick={handleSaveConceptClick}
                disabled={isSavingConcept}
              >
                {isSavingConcept ? 'Menyimpan...' : 'Simpan ke Akun'}
              </button>
            </div>
          </div>
        )}

        {conceptSaveStatus.text && (
          <div className={`v3-concept-status ${conceptSaveStatus.type}`} role="status">
            <span>{conceptSaveStatus.text}</span>
            {conceptSaveStatus.type === 'success' && (
              <button
                type="button"
                className="acc-inline-link"
                onClick={() => navigateTo('dashboard')}
              >
                <span>Buka Analisis Pasar</span>
                <Icon name="arrow-right" width="12px" height="12px" />
              </button>
            )}
          </div>
        )}
      </form>

      {!previewState.hasError && (previewState.isLoading || previewState.items.length > 0) && (
        <section
          className="catalog-strip"
          aria-label="Game terpopuler di dataset Steam"
          onMouseEnter={() => setIsStripPaused(true)}
          onMouseLeave={() => setIsStripPaused(false)}
          onFocus={() => setIsStripPaused(true)}
          onBlur={() => setIsStripPaused(false)}
        >
          <div className="catalog-strip-head">
            <div className="catalog-strip-meta">
              <span className="catalog-strip-kicker">GAME TERPOPULER</span>
              {previewState.total > 0 && (
                <span className="catalog-strip-count">
                  {formatCompact(previewState.total)} game
                </span>
              )}
            </div>

            <div className="catalog-strip-controls">
              {popularSlides.length > 1 && (
                <div className="catalog-strip-pager" aria-label="Navigasi slide game terpopuler">
                  <button
                    type="button"
                    className="catalog-strip-arrow"
                    onClick={() =>
                      setPopularSlide((prev) => (prev - 1 + popularSlides.length) % popularSlides.length)
                    }
                    title="3 game sebelumnya"
                    aria-label="3 game sebelumnya"
                  >
                    <Icon name="arrow-left" width="11px" height="11px" />
                  </button>

                  <div className="catalog-strip-dots" role="tablist" aria-label="Pilih grup game">
                    {popularSlides.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        role="tab"
                        aria-selected={activeSlideIndex === idx}
                        className={`catalog-strip-dot ${activeSlideIndex === idx ? 'active' : ''}`}
                        onClick={() => setPopularSlide(idx)}
                        aria-label={`Tampilkan grup ${idx + 1} dari ${popularSlides.length}`}
                      />
                    ))}
                  </div>

                  <button
                    type="button"
                    className="catalog-strip-arrow"
                    onClick={() => setPopularSlide((prev) => (prev + 1) % popularSlides.length)}
                    title="3 game berikutnya"
                    aria-label="3 game berikutnya"
                  >
                    <Icon name="arrow-right" width="11px" height="11px" />
                  </button>
                </div>
              )}

              <button
                type="button"
                className="catalog-strip-all"
                onClick={() => navigateTo('library')}
              >
                <span>Jelajahi semua</span>
                <Icon name="arrow-right" width="12px" height="12px" />
              </button>
            </div>
          </div>

          <div className="catalog-strip-viewport" aria-busy={previewState.isLoading}>
            {popularSlides.length > 0 ? (
              <div
                className="catalog-strip-track"
                style={{ transform: `translate3d(-${activeSlideIndex * 100}%, 0, 0)` }}
              >
                {popularSlides.map((group, slideIdx) => (
                  <div
                    key={slideIdx}
                    className="catalog-strip-slide"
                    aria-hidden={activeSlideIndex !== slideIdx}
                  >
                    {group.map((game) => {
                      const firstGenre = (game.genres && game.genres[0]) || 'Steam';
                      return (
                        <button
                          key={game.id ?? game.appId ?? game.title}
                          type="button"
                          className="catalog-strip-item"
                          tabIndex={activeSlideIndex === slideIdx ? 0 : -1}
                          onClick={() =>
                            navigateTo('detail', {
                              game: { ...game, source: 'catalog' },
                              source: 'search'
                            })
                          }
                        >
                          <CatalogPreviewThumb game={game} />
                          <div className="catalog-strip-info">
                            <strong className="catalog-strip-title">{game.title}</strong>
                            <span className="catalog-strip-sub">
                              <span>{firstGenre}</span>
                              <span>{game.owners || '-'} pemilik</span>
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            ) : (
              <div className="catalog-strip-slide">
                {[0, 1, 2].map((slot) => (
                  <div key={slot} className="catalog-strip-item skeleton" aria-hidden="true">
                    <div className="catalog-strip-thumb" />
                    <div className="catalog-strip-info">
                      <span className="catalog-strip-skel-line wide" />
                      <span className="catalog-strip-skel-line" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </section>
  );
}
