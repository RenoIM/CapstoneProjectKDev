import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { GENRES, TAGS, EXAMPLE_IDEAS } from '../../constants/data';
import { fetchCatalog, formatCompact } from '../../lib/catalog';
import { Icon } from '../Icons';
import { supabase } from '../../lib/supabase';

const GENRE_LIMIT = 6;
const TAG_LIMIT = 6;
const MAX_GENRES = 5;
const MAX_TAGS = 5;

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
    addSearchHistory
  } = useApp();

  const [hasAttemptedSubmit, setHasAttemptedSubmit] = useState(false);
  const [activeExample, setActiveExample] = useState(null);
  const [showAllGenres, setShowAllGenres] = useState(false);
  const [showAllTags, setShowAllTags] = useState(false);
  const [tagQuery, setTagQuery] = useState('');
  const [previewState, setPreviewState] = useState({
    items: [],
    total: 0,
    isLoading: true,
    hasError: false
  });

  useEffect(() => {
    const controller = new AbortController();

    fetchCatalog({ sort: 'popular', page: 1, page_size: 4 }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        const items = Array.isArray(res?.items) ? res.items.slice(0, 4) : [];
        setPreviewState({
          items,
          total: Number(res?.total) || items.length,
          isLoading: false,
          hasError: false
        });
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

  const visibleGenres = showAllGenres
    ? GENRES
    : GENRES.filter((g, i) => i < GENRE_LIMIT || selectedGenres.includes(g.value));

  const filteredTags = TAGS.filter((t) =>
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

    runRecommendation({
      genres: selectedGenres,
      tags: selectedTags,
      description: description.trim()
    });

    navigateTo('results');
  };

  const length = description.length;
  const remaining = Math.max(20 - trimmedLength, 0);
  const charCountState = remaining > 0 ? 'minimum' : length >= 220 ? 'limit' : 'ready';
  const charCountText = remaining > 0 ? `${length} / 240 · min 20` : `${length} / 240`;
  const meterPercent = Math.min(100, Math.round((length / 240) * 100));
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
                    <span className="chip-emoji">
                      <Icon name={genre.iconType} />
                    </span>
                    {genre.value}
                  </button>
                );
              })}
            </div>

            <div className="v3-cell-foot">
              {GENRES.length > GENRE_LIMIT && (
                <button
                  type="button"
                  className="chip-toggle"
                  onClick={() => setShowAllGenres((v) => !v)}
                >
                  {showAllGenres ? 'Ringkas' : `Semua (${GENRES.length})`}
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
              {!tagQuery.trim() && TAGS.length > TAG_LIMIT && (
                <button
                  type="button"
                  className="chip-toggle"
                  onClick={() => setShowAllTags((v) => !v)}
                >
                  {showAllTags ? 'Ringkas' : `Semua (${TAGS.length})`}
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
              maxLength={240}
              aria-describedby="char-count description-error"
              aria-invalid={hasAttemptedSubmit && !isDescriptionValid}
              placeholder="Tulis mekanik utama & keunikan game (bahasa Inggris disarankan)..."
              rows={3}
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
              <button type="button" className="reset-form-btn" onClick={handleResetForm}>
                Reset
              </button>
            )}
            <button className="submit-button" type="submit">
              <span>Temukan game serupa</span>
              <span className="button-arrow">
                <Icon name="arrow-right" />
              </span>
            </button>
          </div>
        </div>
      </form>

      {!previewState.hasError && (previewState.isLoading || previewState.items.length > 0) && (
        <section className="catalog-strip" aria-label="Game terpopuler di dataset Steam">
          <div className="catalog-strip-head">
            <div className="catalog-strip-meta">
              <span className="catalog-strip-kicker">GAME TERPOPULE</span>
              {previewState.total > 0 && (
                <span className="catalog-strip-count">
                  {formatCompact(previewState.total)} game
                </span>
              )}
            </div>

            <button
              type="button"
              className="catalog-strip-all"
              onClick={() => navigateTo('library')}
            >
              <span>Jelajahi semua</span>
              <Icon name="arrow-right" width="12px" height="12px" />
            </button>
          </div>

          <div className="catalog-strip-frame" aria-busy={previewState.isLoading}>
            {previewState.items.length > 0
              ? previewState.items.map((game) => {
                const firstGenre = (game.genres && game.genres[0]) || 'Steam';
                return (
                  <button
                    key={game.id ?? game.appId ?? game.title}
                    type="button"
                    className="catalog-strip-item"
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
              })
              : [0, 1, 2, 3].map((slot) => (
                <div key={slot} className="catalog-strip-item skeleton" aria-hidden="true">
                  <div className="catalog-strip-thumb" />
                  <div className="catalog-strip-info">
                    <span className="catalog-strip-skel-line wide" />
                    <span className="catalog-strip-skel-line" />
                  </div>
                </div>
              ))}
          </div>
        </section>
      )}
    </section>
  );
}
