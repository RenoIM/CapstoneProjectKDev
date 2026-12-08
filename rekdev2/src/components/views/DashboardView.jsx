import React, { useState, useEffect, useMemo } from 'react';
import { fetchStats, formatCompact } from '../../lib/catalog';
import { Icon } from '../Icons';

// Pilih kelipatan "bulat" (1, 2, 2.5, 5, 10 x 10^n) untuk sumbu grafik
function niceStep(rawStep) {
  if (!(rawStep > 0)) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const unit = [1, 2, 2.5, 5, 10].find((m) => m * pow >= rawStep) || 10;
  return unit * pow;
}

export function DashboardView() {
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

  // Sumbu grafik: 5 garis (0 .. 4 langkah), lebar batang = pemilik / (4 langkah)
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

  const heading = (
    <div className="dashboard-heading">
      <div>
        <span className="step-kicker">ANALISIS PASAR</span>
        <h2 id="dashboard-title">Genre populer di Steam</h2>
        <p>Lihat gambaran minat pemain sebagai bahan pertimbangan ide game-mu.</p>
      </div>
      {stats && (
        <span className="period-select">
          Dataset Steam · {new Intl.NumberFormat('id-ID').format(stats.total_games)} game
        </span>
      )}
    </div>
  );

  if (isLoading || error || !stats) {
    return (
      <section className="dashboard-view" id="dashboard-view" aria-labelledby="dashboard-title">
        {heading}
        {error ? (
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
        )}
      </section>
    );
  }

  const top = stats.top_genre;
  const top5 = chart.rows.slice(0, 5);
  const excluded = (stats.excluded_genres || []).map((g) => g.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()));

  return (
    <section className="dashboard-view" id="dashboard-view" aria-labelledby="dashboard-title">
      {heading}

      <div className="market-kpis">
        <article className="market-kpi">
          <span className="kpi-label">TOTAL ESTIMASI PEMILIK</span>
          <strong>{formatCompact(stats.total_owners)}</strong>
          <span className="kpi-foot">di seluruh dataset</span>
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
    </section>
  );
}
