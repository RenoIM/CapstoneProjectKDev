import React, { useState, useEffect, useMemo } from 'react';
import {
  fetchStats,
  fetchFacets,
  formatCompact,
  formatPrice
} from '../../lib/catalog';
import { fetchMarketAnalysis } from '../../lib/recommender';
import { useApp } from '../../context/AppContext';
import { GENRES, TAGS, EXAMPLE_IDEAS } from '../../constants/data';
import { Icon } from '../Icons';

const MAX_CONCEPT_GENRES = 3;
const MAX_CONCEPT_TAGS = 6;
const MAX_CONCEPT_DESC = 1000;

const DENSITY_TONES = {
  sepi: '#34d399',
  sedang: '#f59e0b',
  padat: '#f87171'
};

// Pilih kelipatan "bulat" (1, 2, 2.5, 5, 10 x 10^n) untuk sumbu grafik global
function niceStep(rawStep) {
  if (!(rawStep > 0)) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const unit = [1, 2, 2.5, 5, 10].find((m) => m * pow >= rawStep) || 10;
  return unit * pow;
}

function formatNumber(n) {
  if (typeof n !== 'number' || Number.isNaN(n)) return '0';
  return new Intl.NumberFormat('id-ID').format(Math.round(n));
}

function formatUsdRange(low, high) {
  if (low == null || high == null) return '-';
  if (low === 0 && high === 0) return 'Gratis ($0)';
  if (Math.abs(low - high) < 0.01) return formatPrice(low);
  return `${formatPrice(low)} – ${formatPrice(high)}`;
}

function hasConceptInput(concept) {
  if (!concept) return false;
  return (
    (concept.genres && concept.genres.length > 0) ||
    (concept.tags && concept.tags.length > 0) ||
    Boolean(concept.description && concept.description.trim())
  );
}

function formatConceptOptionLabel(concept) {
  const title =
    (concept.title || '').trim() ||
    [...(concept.genres || []), ...(concept.tags || [])].slice(0, 3).join(' · ') ||
    'Konsep Tersimpan';
  return concept._localOnly ? `${title} (Lokal)` : title;
}

function compactTierLabel(key, fallback) {
  switch (key) {
    case 'free':
      return 'Gratis';
    case 'under_5':
      return '<$5';
    case '5_10':
      return '$5–10';
    case '10_20':
      return '$10–20';
    case '20_plus':
      return '$20+';
    default:
      return fallback;
  }
}

/* ============================================================================
 * SUBKOMPONEN ANALISIS KONSEP PASAR (v3.2)
 * ========================================================================== */

function MarketDensityCard({ density }) {
  const level = density?.level || 'sedang';
  const toneColor = DENSITY_TONES[level] || DENSITY_TONES.sedang;
  const badgeClass =
    density?.badge === 'OPTIMAL'
      ? 'is-optimal'
      : density?.badge === 'WASPADA'
        ? 'is-waspada'
        : 'is-baik';

  // Busur 180° (semicircle bersih), pusat (110, 102), radius 82 => panjang = pi * 82 = 257.61
  const arcTotal = 257.61;
  const pct = Math.max(8, Math.min(98, Number(density?.gauge_score) || 50));
  const dashOffset = arcTotal * (1 - pct / 100);

  return (
    <article className="mkt-card" aria-labelledby="mkt-density-title">
      <div className="mkt-card-head">
        <h3 id="mkt-density-title">Kepadatan Pasar</h3>
        <span className={`mkt-badge ${badgeClass}`}>{density?.badge || 'BAIK'}</span>
      </div>

      <div className="mkt-gauge-stage">
        <svg
          className="mkt-gauge-svg"
          viewBox="0 0 220 118"
          role="img"
          aria-label={`Kepadatan pasar ${density?.label || '-'}`}
        >
          <path
            d="M 28 102 A 82 82 0 0 1 192 102"
            fill="none"
            stroke="#242836"
            strokeWidth="12"
            strokeLinecap="round"
          />
          <path
            d="M 28 102 A 82 82 0 0 1 192 102"
            fill="none"
            stroke={toneColor}
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={arcTotal}
            strokeDashoffset={dashOffset}
            className="mkt-gauge-arc"
          />
        </svg>
        <div className="mkt-gauge-value">
          <strong style={{ color: toneColor }}>{density?.label || '-'}</strong>
          <span>{formatNumber(density?.similar_count ?? 0)} game serupa</span>
        </div>
      </div>

      <div className="mkt-card-stats">
        <div>
          <span>Kompetisi</span>
          <strong>{density?.competition || '-'}</strong>
        </div>
        <div>
          <span>Potensi Niche</span>
          <strong style={{ color: level === 'sepi' ? '#34d399' : '#f4f3f8' }}>
            {density?.niche_potential || '-'}
          </strong>
        </div>
      </div>
    </article>
  );
}

function MarketPriceCard({ pricing }) {
  const tiers = pricing?.price_tiers || [];
  const recKey = pricing?.recommended_tier_key;
  const maxPct = tiers.reduce((m, t) => Math.max(m, t.percent || 0), 1);

  const avgText = pricing?.avg_price != null ? formatPrice(pricing.avg_price) : '-';
  const paidMedianText = pricing?.paid_median_price != null ? formatPrice(pricing.paid_median_price) : '-';
  const recRangeText = formatUsdRange(pricing?.recommended_low, pricing?.recommended_high);

  return (
    <article className="mkt-card" aria-labelledby="mkt-price-title">
      <div className="mkt-card-head">
        <h3 id="mkt-price-title">Harga Pasar</h3>
        <span className="mkt-unit">USD</span>
      </div>

      <div className="mkt-price-main">
        <div>
          <span className="mkt-sub-lbl">Kisaran Kompetitor</span>
          <strong className="mkt-big-num">
            {formatUsdRange(pricing?.range_low, pricing?.range_high)}
          </strong>
        </div>
        <div className="mkt-rec-pill">
          <span>Rekomendasi Rilis</span>
          <strong>{recRangeText}</strong>
        </div>
      </div>

      {tiers.length > 0 && (
        <div className="mkt-tier-cols" role="img" aria-label="Distribusi segmen harga">
          {tiers.map((tier) => {
            const isRec = tier.key === recKey;
            const hPct = Math.max(10, Math.round(((tier.percent || 0) / maxPct) * 100));
            return (
              <div
                key={tier.key}
                className={`mkt-tier-col ${isRec ? 'is-rec' : ''}`}
                title={`${tier.label}: ${tier.games} game (${Math.round(tier.percent)}%) · Rata-rata pemilik ${formatCompact(tier.avg_owners || 0)}`}
              >
                <span className="mkt-col-val">{Math.round(tier.percent)}%</span>
                <div className="mkt-col-track">
                  <span style={{ height: `${hPct}%` }} />
                </div>
                <span className="mkt-col-lbl">{compactTierLabel(tier.key, tier.label)}</span>
              </div>
            );
          })}
        </div>
      )}

      <div className="mkt-card-stats is-three">
        <div>
          <span>Rata-rata Steam</span>
          <strong>{avgText}</strong>
        </div>
        <div>
          <span>Median Berbayar</span>
          <strong>{paidMedianText}</strong>
        </div>
        <div>
          <span>Game Gratis</span>
          <strong>{Math.round(pricing?.free_share ?? 0)}%</strong>
        </div>
      </div>
    </article>
  );
}

function MarketKpiStrip({ demand }) {
  return (
    <div className="mkt-kpi-strip" role="region" aria-label="Ringkasan minat pasar">
      <div>
        <span>Rata-rata Pemilik</span>
        <strong>{formatCompact(demand?.avg_owners ?? 0)}</strong>
      </div>
      <div>
        <span>Median Pemilik</span>
        <strong>{formatCompact(demand?.median_owners ?? 0)}</strong>
      </div>
      <div>
        <span>Tembus ≥ 50 rb</span>
        <strong className="is-lime">{Math.round(demand?.hit_rate ?? 0)}%</strong>
      </div>
      <div>
        <span>Ulasan Positif</span>
        <strong>
          {demand?.avg_positive_pct != null ? `${Math.round(demand.avg_positive_pct)}%` : '-'}
        </strong>
      </div>
    </div>
  );
}

function MarketTrendsAndTagsCard({
  demand,
  insights,
  activeTags,
  onAddDifferentiationTag
}) {
  const trends = demand?.yearly_trends || [];
  const maxTrendGames = trends.reduce((m, t) => Math.max(m, t.games || 0), 1);
  const diffTags = insights?.differentiation_tags || [];
  const canAddTag = (activeTags?.length || 0) < MAX_CONCEPT_TAGS;

  return (
    <article className="mkt-card" aria-labelledby="mkt-trend-title">
      <div className="mkt-card-head">
        <h3 id="mkt-trend-title">Tren Rilis &amp; Peluang Tag</h3>
      </div>

      {trends.length > 0 && (
        <div className="mkt-trend-cols" role="img" aria-label="Tren rilis per tahun">
          {trends.map((item) => {
            const hPct = Math.max(12, Math.round(((item.games || 0) / maxTrendGames) * 100));
            const isPeak = (item.games || 0) === maxTrendGames;
            return (
              <div
                key={item.year}
                className={`mkt-tier-col ${isPeak ? 'is-rec' : ''}`}
                title={`${item.year}: ${item.games} game · Hit rate ≥50rb: ${item.hit_rate}%`}
              >
                <span className="mkt-col-val">{item.games}</span>
                <div className="mkt-col-track">
                  <span style={{ height: `${hPct}%` }} />
                </div>
                <span className="mkt-col-lbl">{item.year}</span>
              </div>
            );
          })}
        </div>
      )}

      <div className="mkt-tags-section">
        <div className="mkt-tags-head">
          <span>Tambah tag pembeda untuk diuji</span>
          {!canAddTag && <small>Maks. {MAX_CONCEPT_TAGS} tag</small>}
        </div>

        {diffTags.length > 0 ? (
          <div className="mkt-tag-chips">
            {diffTags.map((t) => (
              <button
                key={t.token || t.name}
                type="button"
                className="mkt-tag-chip"
                disabled={!canAddTag}
                onClick={() => onAddDifferentiationTag(t.name)}
                title={`Dipakai ${Math.round(t.share_pct)}% kompetitor · Hit rate ${Math.round(t.hit_rate)}%`}
              >
                + {t.name}
              </button>
            ))}
          </div>
        ) : (
          <span className="mkt-empty-txt">Belum ada saran tag tambahan.</span>
        )}
      </div>
    </article>
  );
}

function MarketCompetitorsCard({ insights, onSearchSimilar }) {
  const reasons = insights?.similarity_reasons || [];

  return (
    <article className="mkt-card" aria-labelledby="mkt-comp-title">
      <div className="mkt-card-head">
        <h3 id="mkt-comp-title">Acuan Kemiripan Terdekat</h3>
        <button type="button" className="mkt-link" onClick={onSearchSimilar}>
          Jelajahi di Cari Game →
        </button>
      </div>

      {reasons.length > 0 ? (
        <ul className="mkt-comp-list">
          {reasons.map((item) => {
            const highlights = [
              ...(item.matchedGenres || []).slice(0, 2),
              ...(item.matchedTags || []).slice(0, 2),
              ...(item.matchedKeywords || []).slice(0, 2)
            ];
            return (
              <li key={item.id ?? item.appId ?? item.title} className="mkt-comp-row">
                {item.headerImage ? (
                  <img
                    src={item.headerImage}
                    alt={item.title}
                    className="mkt-comp-thumb"
                    loading="lazy"
                  />
                ) : (
                  <div className="mkt-comp-thumb is-fallback" aria-hidden="true">
                    {(item.title || '?').slice(0, 2).toUpperCase()}
                  </div>
                )}

                <div className="mkt-comp-body">
                  <div className="mkt-comp-top">
                    <strong title={item.title}>{item.title}</strong>
                    <span className="mkt-sim-pill">{item.similarity}%</span>
                  </div>
                  <div className="mkt-comp-meta">
                    <span>{item.owners || '-'} pemilik</span>
                    <span>·</span>
                    <span>{item.price != null ? formatPrice(item.price) : '-'}</span>
                    {highlights.length > 0 && (
                      <>
                        <span>·</span>
                        <span className="mkt-comp-tags">{highlights.join(', ')}</span>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <span className="mkt-empty-txt">Tidak ada acuan kompetitor terdekat.</span>
      )}
    </article>
  );
}

/* ============================================================================
 * SUBKOMPONEN STATISTIK GENRE GLOBAL (PERTAHANKAN v3.1.1)
 * ========================================================================== */

function GlobalGenreStatsSection() {
  const [stats, setStats] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedCompareGenres, setSelectedCompareGenres] = useState([]);
  const [compareNotice, setCompareNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setIsLoading(true);
    setError('');
    fetchStats(controller.signal)
      .then((res) => {
        setStats(res);
        setIsLoading(false);
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setError(err.message || 'Gagal memuat statistik.');
        setIsLoading(false);
      });
    return () => controller.abort();
  }, [reloadKey]);

  const chart = useMemo(() => {
    const genres = stats?.genres || [];
    const max = genres.reduce((m, g) => Math.max(m, g.owners), 0);
    const step = niceStep(max / 4);
    const axisMax = step * 4;
    return {
      ticks: [0, 1, 2, 3, 4].map((i) => (i === 0 ? '0' : formatCompact(step * i))),
      rows: genres.map((g) => ({
        ...g,
        barPercent: axisMax > 0 ? Math.min(100, (g.owners / axisMax) * 100) : 0,
        label: formatCompact(g.owners)
      }))
    };
  }, [stats]);

  const handleToggleCompare = (genreName) => {
    setCompareNotice('');
    if (selectedCompareGenres.includes(genreName)) {
      setSelectedCompareGenres((prev) => prev.filter((g) => g !== genreName));
      return;
    }
    if (selectedCompareGenres.length >= 3) {
      setCompareNotice('Maksimal tiga genre dapat dibandingkan sekaligus.');
      return;
    }
    setSelectedCompareGenres((prev) => [...prev, genreName]);
  };

  const getCompareStatusText = () => {
    if (compareNotice) return compareNotice;
    if (selectedCompareGenres.length === 0) {
      return 'Pilih genre untuk membandingkan jumlah pemilik.';
    }
    const summary = selectedCompareGenres.map((name) => {
      const g = chart.rows.find((item) => item.name === name);
      return `${name} ${g?.label || ''}`;
    });
    return `${selectedCompareGenres.length} genre dipilih: ${summary.join(' · ')}`;
  };

  if (isLoading || error || !stats) {
    return error ? (
      <div className="market-panel" role="alert" style={{ padding: 24 }}>
        <p>{error}</p>
        <button type="button" className="edit-search-button" onClick={() => setReloadKey((k) => k + 1)}>
          <span>Coba lagi</span>
        </button>
      </div>
    ) : (
      <p className="market-panel" role="status" style={{ padding: 24 }}>
        Menghitung statistik dari dataset…
      </p>
    );
  }

  const top = stats.top_genre;
  const top5 = chart.rows.slice(0, 5);
  const excluded = (stats.excluded_genres || []).map((g) =>
    g.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  );

  return (
    <>
      <div className="market-kpis">
        <article className="market-kpi">
          <span className="kpi-label">TOTAL ESTIMASI PEMILIK</span>
          <strong>{formatCompact(stats.total_owners)}</strong>
          <span className="kpi-foot">di seluruh dataset ({formatNumber(stats.total_games)} game)</span>
          <span className="kpi-symbol">
            <Icon name="users" />
          </span>
        </article>

        <article className="market-kpi">
          <span className="kpi-label">RATA-RATA PER GENRE</span>
          <strong>{formatCompact(stats.avg_owners_per_genre)}</strong>
          <span className="kpi-foot">estimasi pemilik, {chart.rows.length} genre teratas</span>
          <span className="kpi-symbol">
            <Icon name="chart" />
          </span>
        </article>

        <article className="market-kpi accent-kpi">
          <span className="kpi-label">GENRE TERATAS</span>
          <strong>{top ? top.name : '-'}</strong>
          <span className="kpi-foot">{top ? formatCompact(top.owners) : '-'} estimasi pemilik</span>
          <span className="kpi-symbol">
            <Icon name="sparkle" />
          </span>
        </article>
      </div>

      <div className="dashboard-grid">
        <section className="market-panel chart-panel" aria-labelledby="owners-chart-title">
          <div className="panel-heading">
            <div>
              <span className="panel-eyebrow">PEMINAT PER GENRE</span>
              <h3 id="owners-chart-title">Estimasi jumlah pemilik</h3>
            </div>
            <span className="chart-legend">
              <i></i> Pemilik
            </span>
          </div>

          <div
            className="genre-chart"
            role="img"
            aria-label="Grafik estimasi pemilik per genre berdasarkan dataset Steam."
          >
            <div className="chart-gridlines">
              <i></i>
              <i></i>
              <i></i>
              <i></i>
              <i></i>
            </div>

            {chart.rows.map((g) => {
              const isSelected = selectedCompareGenres.includes(g.name);
              const isMuted = selectedCompareGenres.length > 0 && !isSelected;

              let rowClass = 'chart-row';
              if (isSelected) rowClass += ' comparison-highlight';
              if (isMuted) rowClass += ' comparison-muted';

              return (
                <div key={g.token} className={rowClass} data-genre={g.name}>
                  <span>{g.name}</span>
                  <div className="bar-track">
                    <i style={{ '--bar': `${g.barPercent}%` }}></i>
                  </div>
                  <b>{g.label}</b>
                </div>
              );
            })}
          </div>

          <div className="chart-axis">
            {chart.ticks.map((t, i) => (
              <span key={i}>{t}</span>
            ))}
          </div>
        </section>

        <aside className="market-panel ranking-panel">
          <div className="panel-heading">
            <div>
              <span className="panel-eyebrow">PERINGKAT</span>
              <h3>Genre paling ramai</h3>
            </div>
            <span className="ranking-badge">TOP {top5.length}</span>
          </div>

          <ol className="genre-ranking">
            {top5.map((item, i) => (
              <li key={item.token}>
                <span className={`rank-number ${i === 0 ? 'rank-first' : ''}`}>
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="rank-copy">
                  <strong>{item.name}</strong>
                  <small>{item.label} pemilik</small>
                </span>
                <span className="rank-share">{Math.round(item.percent)}%</span>
              </li>
            ))}
          </ol>

          <div className="ranking-insight">
            <span>
              <Icon name="bulb" />
            </span>
            <p>{top ? `${top.name} punya estimasi pemilik paling tinggi pada dataset ini.` : '-'}</p>
          </div>
        </aside>
      </div>

      <section className="market-panel compare-panel" aria-labelledby="compare-title">
        <div className="panel-heading">
          <div>
            <span className="panel-eyebrow">BANDINGKAN</span>
            <h3 id="compare-title">Pilih genre untuk dibandingkan</h3>
          </div>
          <span className="compare-limit">MAKS. 3</span>
        </div>

        <div
          className="genre-compare-options"
          id="genre-compare-options"
          aria-label="Pilih genre untuk dibandingkan"
        >
          {chart.rows.map((g) => {
            const isSelected = selectedCompareGenres.includes(g.name);
            return (
              <button
                key={g.token}
                type="button"
                data-genre={g.name}
                className={isSelected ? 'selected' : ''}
                aria-pressed={isSelected}
                onClick={() => handleToggleCompare(g.name)}
              >
                {g.name}
              </button>
            );
          })}
        </div>

        <p className="compare-status" id="compare-status" role="status" aria-live="polite">
          {getCompareStatusText()}
        </p>
      </section>

      <p className="dashboard-disclaimer">
        Estimasi pemilik dihitung dari titik tengah rentang pada dataset Steam, jadi bersifat perkiraan. Satu game
        bisa masuk lebih dari satu genre, sehingga angka antar-genre tidak dijumlahkan
        {excluded.length > 0 ? `, dan ${excluded.join(' serta ')} tidak ikut dihitung` : ''}.
      </p>
    </>
  );
}

/* ============================================================================
 * VIEW UTAMA: DASHBOARDVIEW (v3.2)
 * ========================================================================== */

export function DashboardView() {
  const {
    navigateTo,
    isLoggedIn,
    selectedGenres,
    setSelectedGenres,
    selectedTags,
    setSelectedTags,
    description,
    setDescription,
    savedConcepts,
    isLoadingConcepts,
    isSavingConcept,
    conceptsNotice,
    selectedConceptId,
    setSelectedConceptId,
    activeMarketConcept,
    setActiveMarketConcept,
    saveConcept,
    deleteConcept
  } = useApp();

  const [activeTab, setActiveTab] = useState('concept'); // 'concept' | 'global'
  const [facets, setFacets] = useState({ genres: [], tags: [] });
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editorMode, setEditorMode] = useState('new'); // 'new' | 'edit'
  const [draftTitle, setDraftTitle] = useState('');
  const [draftGenres, setDraftGenres] = useState([]);
  const [draftTags, setDraftTags] = useState([]);
  const [draftDesc, setDraftDesc] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [toolbarFeedback, setToolbarFeedback] = useState({ type: '', text: '', needsAuth: false });
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [analysisReloadKey, setAnalysisReloadKey] = useState(0);
  const [analysisState, setAnalysisState] = useState({
    isLoading: false,
    error: '',
    data: null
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
        /* fallback daftar statis */
      });
    return () => controller.abort();
  }, []);

  const allGenres = useMemo(() => {
    const seen = new Set(GENRES.map((g) => g.value.toLowerCase()));
    const extra = (facets.genres || [])
      .filter((g) => g?.label && !seen.has(g.label.toLowerCase()))
      .slice(0, 12)
      .map((g) => g.label);
    return [...GENRES.map((g) => g.value), ...extra];
  }, [facets.genres]);

  const allTags = useMemo(() => {
    const seen = new Set(TAGS.map((t) => t.toLowerCase()));
    const extra = (facets.tags || [])
      .map((t) => t?.label)
      .filter((label) => label && !seen.has(label.toLowerCase()));
    return [...TAGS, ...extra];
  }, [facets.tags]);

  const visibleTags = useMemo(() => {
    const needle = tagFilter.trim().toLowerCase();
    const list = needle
      ? allTags.filter((t) => t.toLowerCase().includes(needle))
      : allTags.slice(0, 24);
    const chosenExtras = draftTags.filter((t) => !list.includes(t));
    return [...chosenExtras, ...list];
  }, [allTags, tagFilter, draftTags]);

  const searchDraftConcept = useMemo(() => {
    const hasDraft =
      (selectedGenres && selectedGenres.length > 0) ||
      (selectedTags && selectedTags.length > 0) ||
      Boolean(description && description.trim().length >= 3);
    if (!hasDraft) return null;
    return {
      id: '__draft__',
      title: 'Draf dari Cari Game',
      genres: selectedGenres || [],
      tags: selectedTags || [],
      description: description || ''
    };
  }, [selectedGenres, selectedTags, description]);

  const resolvedConcept = useMemo(() => {
    if (hasConceptInput(activeMarketConcept)) {
      return activeMarketConcept;
    }
    if (searchDraftConcept) {
      return searchDraftConcept;
    }
    if (savedConcepts.length > 0) {
      const picked =
        savedConcepts.find((c) => String(c.id) === String(selectedConceptId)) ||
        savedConcepts[0];
      return {
        id: picked.id,
        title: picked.title,
        genres: picked.genres || [],
        tags: picked.tags || [],
        description: picked.description || ''
      };
    }
    return null;
  }, [activeMarketConcept, searchDraftConcept, savedConcepts, selectedConceptId]);

  const selectedSavedConcept = useMemo(() => {
    if (!resolvedConcept?.id) return null;
    return savedConcepts.find((c) => String(c.id) === String(resolvedConcept.id)) || null;
  }, [savedConcepts, resolvedConcept]);

  const currentSelectValue = useMemo(() => {
    if (selectedSavedConcept) return String(selectedSavedConcept.id);
    if (resolvedConcept?.id === '__draft__') return '__draft__';
    return '__active__';
  }, [selectedSavedConcept, resolvedConcept]);

  const conceptQueryKey = useMemo(() => {
    if (!hasConceptInput(resolvedConcept)) return '';
    return JSON.stringify({
      genres: resolvedConcept.genres || [],
      tags: resolvedConcept.tags || [],
      description: (resolvedConcept.description || '').trim()
    });
  }, [resolvedConcept]);

  useEffect(() => {
    if (activeTab !== 'concept' || !conceptQueryKey) {
      return undefined;
    }

    const parsed = JSON.parse(conceptQueryKey);
    const controller = new AbortController();
    setAnalysisState((prev) => ({ ...prev, isLoading: true, error: '' }));

    fetchMarketAnalysis({
      genres: parsed.genres,
      tags: parsed.tags,
      description: parsed.description,
      signal: controller.signal
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        setAnalysisState({ isLoading: false, error: '', data: res });
      })
      .catch((err) => {
        if (controller.signal.aborted || err.name === 'AbortError') return;
        const rawMsg = err?.message || 'Gagal menganalisis pasar konsep.';
        const friendlyMsg = /404|not found/i.test(rawMsg)
          ? 'Endpoint /market-analysis belum aktif. Restart uvicorn di folder rekdev-api.'
          : rawMsg;
        setAnalysisState({ isLoading: false, error: friendlyMsg, data: null });
      });

    return () => controller.abort();
  }, [activeTab, conceptQueryKey, analysisReloadKey]);

  const openEditor = (mode) => {
    setToolbarFeedback({ type: '', text: '', needsAuth: false });
    setConfirmDeleteId('');
    setEditorMode(mode);
    setTagFilter('');

    if (mode === 'edit' && resolvedConcept) {
      setDraftTitle(resolvedConcept.id === '__draft__' ? '' : resolvedConcept.title || '');
      setDraftGenres([...(resolvedConcept.genres || [])]);
      setDraftTags([...(resolvedConcept.tags || [])]);
      setDraftDesc(resolvedConcept.description || '');
    } else {
      setDraftTitle('');
      setDraftGenres([]);
      setDraftTags([]);
      setDraftDesc('');
    }
    setIsEditorOpen(true);
  };

  const handleToggleDraftGenre = (g) => {
    setDraftGenres((prev) => {
      if (prev.includes(g)) return prev.filter((item) => item !== g);
      if (prev.length >= MAX_CONCEPT_GENRES) return prev;
      return [...prev, g];
    });
  };

  const handleToggleDraftTag = (t) => {
    setDraftTags((prev) => {
      if (prev.includes(t)) return prev.filter((item) => item !== t);
      if (prev.length >= MAX_CONCEPT_TAGS) return prev;
      return [...prev, t];
    });
  };

  const handleSelectDropdown = (e) => {
    const val = e.target.value;
    setToolbarFeedback({ type: '', text: '', needsAuth: false });
    setConfirmDeleteId('');
    setIsEditorOpen(false);

    if (val === '__draft__' && searchDraftConcept) {
      setSelectedConceptId('');
      setActiveMarketConcept(searchDraftConcept);
      return;
    }

    const found = savedConcepts.find((c) => String(c.id) === val);
    if (found) {
      setSelectedConceptId(String(found.id));
      setActiveMarketConcept({
        id: found.id,
        title: found.title,
        genres: found.genres || [],
        tags: found.tags || [],
        description: found.description || ''
      });
    }
  };

  const handleAnalyzeDraft = () => {
    const cleanDesc = draftDesc.trim();
    if (draftGenres.length === 0 && draftTags.length === 0 && cleanDesc.length < 3) {
      setToolbarFeedback({
        type: 'error',
        text: 'Isi minimal satu genre, tag, atau deskripsi.',
        needsAuth: false
      });
      return;
    }

    setToolbarFeedback({ type: '', text: '', needsAuth: false });
    setSelectedConceptId('');
    setActiveMarketConcept({
      id: '__custom__',
      title: draftTitle.trim() || 'Ide Baru',
      genres: [...draftGenres],
      tags: [...draftTags],
      description: cleanDesc
    });
    setIsEditorOpen(false);
  };

  const handleSaveAndAnalyze = async () => {
    const cleanDesc = draftDesc.trim();
    if (draftGenres.length === 0 && draftTags.length === 0 && cleanDesc.length < 3) {
      setToolbarFeedback({
        type: 'error',
        text: 'Isi minimal satu genre, tag, atau deskripsi.',
        needsAuth: false
      });
      return;
    }

    const res = await saveConcept({
      title: draftTitle.trim(),
      genres: [...draftGenres],
      tags: [...draftTags],
      description: cleanDesc
    });

    if (res.requiresAuth) {
      setActiveMarketConcept({
        id: '__custom__',
        title: draftTitle.trim() || 'Ide Baru',
        genres: [...draftGenres],
        tags: [...draftTags],
        description: cleanDesc
      });
      setIsEditorOpen(false);
      setToolbarFeedback({
        type: 'info',
        text: 'Masuk ke akun untuk menyimpan konsep ke Supabase.',
        needsAuth: true
      });
      return;
    }

    if (!res.success) {
      setToolbarFeedback({
        type: 'error',
        text: res.error || 'Gagal menyimpan konsep.',
        needsAuth: false
      });
      return;
    }

    setIsEditorOpen(false);
    setToolbarFeedback({
      type: 'success',
      text: res.localOnly ? 'Disimpan di browser.' : 'Disimpan ke Supabase.',
      needsAuth: false
    });
  };

  const handleDeleteSelected = async () => {
    if (!selectedSavedConcept) return;
    const idStr = String(selectedSavedConcept.id);

    if (confirmDeleteId !== idStr) {
      setConfirmDeleteId(idStr);
      return;
    }

    const res = await deleteConcept(selectedSavedConcept.id);
    setConfirmDeleteId('');

    if (!res.success) {
      setToolbarFeedback({
        type: 'error',
        text: res.error || 'Gagal menghapus konsep.',
        needsAuth: Boolean(res.requiresAuth)
      });
      return;
    }

    const remaining = savedConcepts.filter((c) => String(c.id) !== idStr);
    if (remaining.length > 0) {
      const next = remaining[0];
      setSelectedConceptId(String(next.id));
      setActiveMarketConcept({
        id: next.id,
        title: next.title,
        genres: next.genres || [],
        tags: next.tags || [],
        description: next.description || ''
      });
    } else {
      setActiveMarketConcept(searchDraftConcept || null);
    }

    setToolbarFeedback({
      type: 'success',
      text: 'Konsep dihapus.',
      needsAuth: false
    });
  };

  const handleApplyExample = (idea) => {
    setToolbarFeedback({ type: '', text: '', needsAuth: false });
    setSelectedConceptId('');
    setIsEditorOpen(false);
    setActiveMarketConcept({
      id: '__example__',
      title: idea.title,
      genres: [...(idea.genres || [])],
      tags: [...(idea.tags || [])],
      description: idea.description || ''
    });
  };

  const handleAddDifferentiationTag = (tagName) => {
    if (!resolvedConcept) return;
    const currentTags = resolvedConcept.tags || [];
    if (currentTags.includes(tagName) || currentTags.length >= MAX_CONCEPT_TAGS) return;
    setSelectedConceptId('');
    setActiveMarketConcept({
      ...resolvedConcept,
      id: '__custom__',
      title: resolvedConcept.title ? `${resolvedConcept.title} (+${tagName})` : 'Eksplorasi Tag',
      tags: [...currentTags, tagName]
    });
  };

  const handleOpenInSearch = () => {
    if (!resolvedConcept) {
      navigateTo('search');
      return;
    }
    setSelectedGenres([...(resolvedConcept.genres || [])]);
    setSelectedTags([...(resolvedConcept.tags || [])]);
    setDescription(resolvedConcept.description || '');
    navigateTo('search');
  };

  const data = analysisState.data;

  return (
    <section className="dashboard-view mkt-page" id="dashboard-view" aria-labelledby="dashboard-title">
      <div className="mkt-top">
        <h2 id="dashboard-title">
          {activeTab === 'concept' ? 'Analisis Pasar' : 'Statistik Genre Global'}
        </h2>

        <div className="mkt-tabs" role="tablist" aria-label="Mode tampilan analisis pasar">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'concept'}
            className={activeTab === 'concept' ? 'active' : ''}
            onClick={() => setActiveTab('concept')}
          >
            Analisis Konsep
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'global'}
            className={activeTab === 'global' ? 'active' : ''}
            onClick={() => setActiveTab('global')}
          >
            Statistik Global
          </button>
        </div>
      </div>

      {activeTab === 'global' ? (
        <GlobalGenreStatsSection />
      ) : (
        <div className="mkt-body">
          {/* Satu Bar Terpadu: Pilih Konsep + Ringkasan Aktif */}
          <div className="mkt-concept-strip" role="region" aria-label="Konsep yang dianalisis">
            <div className="mkt-strip-controls">
              <select
                id="mkt-concept-select"
                className="mkt-select"
                aria-label="Pilih konsep tersimpan"
                value={currentSelectValue}
                onChange={handleSelectDropdown}
                disabled={isLoadingConcepts && savedConcepts.length === 0}
              >
                {savedConcepts.length === 0 && !searchDraftConcept && !resolvedConcept && (
                  <option value="__active__">Belum ada konsep tersimpan</option>
                )}
                {!selectedSavedConcept && resolvedConcept && resolvedConcept.id !== '__draft__' && (
                  <option value="__active__">
                    {resolvedConcept.title || 'Konsep aktif'}
                  </option>
                )}
                {searchDraftConcept && (
                  <option value="__draft__">
                    Draf Cari Game ({searchDraftConcept.genres.join(', ') || 'Deskripsi'})
                  </option>
                )}
                {savedConcepts.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {formatConceptOptionLabel(c)}
                  </option>
                ))}
              </select>

              <div className="mkt-strip-btns">
                <button
                  type="button"
                  className={`mkt-btn ${isEditorOpen && editorMode === 'new' ? 'active' : ''}`}
                  onClick={() =>
                    isEditorOpen && editorMode === 'new' ? setIsEditorOpen(false) : openEditor('new')
                  }
                >
                  {isEditorOpen && editorMode === 'new' ? 'Tutup' : '+ Ide baru'}
                </button>

                {resolvedConcept && (
                  <button type="button" className="mkt-btn" onClick={() => openEditor('edit')}>
                    Edit
                  </button>
                )}

                {selectedSavedConcept && (
                  <>
                    <button
                      type="button"
                      className={`mkt-btn mkt-btn-del ${confirmDeleteId === String(selectedSavedConcept.id) ? 'confirming' : ''}`}
                      onClick={handleDeleteSelected}
                    >
                      {confirmDeleteId === String(selectedSavedConcept.id) ? 'Hapus?' : 'Hapus'}
                    </button>
                    {confirmDeleteId === String(selectedSavedConcept.id) && (
                      <button
                        type="button"
                        className="mkt-btn"
                        onClick={() => setConfirmDeleteId('')}
                      >
                        Batal
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {resolvedConcept && (
              <div className="mkt-strip-summary">
                <div className="mkt-strip-chips">
                  {(resolvedConcept.genres || []).map((g) => (
                    <span key={g} className="mkt-chip-sm is-genre">{g}</span>
                  ))}
                  {(resolvedConcept.tags || []).map((t) => (
                    <span key={t} className="mkt-chip-sm">{t}</span>
                  ))}
                </div>
                {resolvedConcept.description?.trim() && (
                  <p className="mkt-strip-desc" title={resolvedConcept.description}>
                    {resolvedConcept.description}
                  </p>
                )}
              </div>
            )}
          </div>

          {conceptsNotice && (
            <div className="mkt-alert" role="status">
              <span>{conceptsNotice}</span>
            </div>
          )}

          {toolbarFeedback.text && (
            <div className={`mkt-alert is-${toolbarFeedback.type || 'info'}`} role="status">
              <span>{toolbarFeedback.text}</span>
              {toolbarFeedback.needsAuth && !isLoggedIn && (
                <button
                  type="button"
                  className="mkt-link"
                  onClick={() => navigateTo('account')}
                >
                  Masuk →
                </button>
              )}
            </div>
          )}

          {/* Editor Konsep Inline */}
          {isEditorOpen && (
            <section className="v3-console mkt-editor" aria-label="Editor konsep ide game">
              <div className="mkt-editor-bar">
                <h3>{editorMode === 'edit' ? 'Edit Konsep' : 'Konsep Baru'}</h3>
                <button
                  type="button"
                  className="mkt-btn"
                  onClick={() => setIsEditorOpen(false)}
                >
                  Tutup
                </button>
              </div>

              <div className="mkt-editor-title-row">
                <input
                  id="mkt-draft-title"
                  type="text"
                  className="v3-concept-title-input"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="Nama konsep (opsional)..."
                  maxLength={80}
                />
              </div>

              <div className="v3-grid">
                <div className="v3-cell">
                  <div className="v3-cell-head">
                    <span className="v3-cell-label">GENRE</span>
                    <span className="v3-count">
                      {draftGenres.length}/{MAX_CONCEPT_GENRES}
                    </span>
                  </div>
                  <div className="mkt-chip-pool">
                    {allGenres.map((genreName) => {
                      const active = draftGenres.includes(genreName);
                      const disabled = !active && draftGenres.length >= MAX_CONCEPT_GENRES;
                      return (
                        <button
                          key={genreName}
                          type="button"
                          className={`mkt-chip-btn ${active ? 'active genre' : ''}`}
                          disabled={disabled}
                          onClick={() => handleToggleDraftGenre(genreName)}
                        >
                          {genreName}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="v3-cell">
                  <div className="v3-cell-head">
                    <span className="v3-cell-label">TAG ({draftTags.length}/{MAX_CONCEPT_TAGS})</span>
                    <input
                      type="search"
                      className="v3-tag-search"
                      value={tagFilter}
                      onChange={(e) => setTagFilter(e.target.value)}
                      placeholder="Cari tag..."
                    />
                  </div>
                  <div className="mkt-chip-pool">
                    {visibleTags.map((tagName) => {
                      const active = draftTags.includes(tagName);
                      const disabled = !active && draftTags.length >= MAX_CONCEPT_TAGS;
                      return (
                        <button
                          key={tagName}
                          type="button"
                          className={`mkt-chip-btn ${active ? 'active' : ''}`}
                          disabled={disabled}
                          onClick={() => handleToggleDraftTag(tagName)}
                        >
                          {tagName}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="v3-desc-cell">
                <div className="textarea-wrap">
                  <textarea
                    id="mkt-draft-desc"
                    rows={3}
                    maxLength={MAX_CONCEPT_DESC}
                    value={draftDesc}
                    onChange={(e) => setDraftDesc(e.target.value)}
                    placeholder="Tulis deskripsi singkat konsep game (bahasa Inggris disarankan)..."
                  />
                </div>
              </div>

              <div className="v3-footer">
                <div className="v3-footer-actions">
                  <button
                    type="button"
                    className="reset-form-btn"
                    onClick={handleAnalyzeDraft}
                  >
                    Analisis saja
                  </button>
                  <button
                    type="button"
                    className="submit-button"
                    disabled={isSavingConcept}
                    onClick={handleSaveAndAnalyze}
                  >
                    <span>{isSavingConcept ? 'Menyimpan...' : 'Simpan & Analisis'}</span>
                    <span className="button-arrow">
                      <Icon name="arrow-right" />
                    </span>
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Belum Ada Konsep Aktif */}
          {!resolvedConcept && (
            <section className="mkt-card mkt-empty">
              <h3>Pilih atau buat konsep game</h3>
              <div className="mkt-example-row">
                {Object.entries(EXAMPLE_IDEAS).map(([key, idea]) => (
                  <button
                    key={key}
                    type="button"
                    className="preset-pill"
                    onClick={() => handleApplyExample(idea)}
                  >
                    <span className="preset-dot" style={{ background: '#c7f36b' }} />
                    <span>{idea.title}</span>
                  </button>
                ))}
              </div>
              <div className="mkt-example-row">
                <button type="button" className="edit-search-button" onClick={() => openEditor('new')}>
                  + Ide baru
                </button>
                <button type="button" className="mkt-btn" onClick={() => navigateTo('search')}>
                  Cari Game →
                </button>
              </div>
            </section>
          )}

          {/* Memuat / Error / Data Kurang */}
          {resolvedConcept && analysisState.isLoading && (
            <div className="mkt-card mkt-state" role="status">
              Menganalisis data pasar…
            </div>
          )}

          {resolvedConcept && !analysisState.isLoading && analysisState.error && (
            <div className="mkt-card mkt-state mkt-state-row" role="alert">
              <span>{analysisState.error}</span>
              <button
                type="button"
                className="edit-search-button"
                onClick={() => setAnalysisReloadKey((k) => k + 1)}
              >
                Coba lagi
              </button>
            </div>
          )}

          {resolvedConcept && !analysisState.isLoading && !analysisState.error && data && !data.available && (
            <div className="mkt-card mkt-state mkt-state-row" role="status">
              <span>Kata kunci konsep belum cukup dikenali di dataset Steam.</span>
              <button type="button" className="edit-search-button" onClick={() => openEditor('edit')}>
                Edit konsep
              </button>
            </div>
          )}

          {/* Data Hasil Analisis */}
          {resolvedConcept && !analysisState.isLoading && !analysisState.error && data?.available && (
            <>
              <div className="mkt-hero-grid">
                <MarketDensityCard density={data.density} />
                <MarketPriceCard pricing={data.pricing} />
              </div>

              <MarketKpiStrip demand={data.demand} />

              <div className="mkt-bottom-grid">
                <MarketTrendsAndTagsCard
                  demand={data.demand}
                  insights={data.niche_insights}
                  activeTags={resolvedConcept.tags || []}
                  onAddDifferentiationTag={handleAddDifferentiationTag}
                />
                <MarketCompetitorsCard
                  insights={data.niche_insights}
                  onSearchSimilar={handleOpenInSearch}
                />
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
