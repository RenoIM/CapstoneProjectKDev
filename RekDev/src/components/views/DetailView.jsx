import React from 'react';
import { useApp } from '../../context/AppContext';
import { Icon } from '../Icons';

export function DetailView() {
  const { navigateTo, selectedGame, detailSource } = useApp();

  const isFromLibrary = detailSource === 'library';
  const backLabel = isFromLibrary ? 'Kembali ke Jelajah Game' : 'Kembali ke hasil';

  const handleBack = () => {
    navigateTo(isFromLibrary ? 'library' : 'results');
  };

  if (!selectedGame) {
    return (
      <section className="game-detail-view" id="game-detail-view" aria-labelledby="detail-title">
        <button
          type="button"
          className="edit-search-button back-results"
          id="back-to-results"
          onClick={handleBack}
        >
          <Icon name="arrow-left" /> <span>{backLabel}</span>
        </button>

        <div className="detail-not-found" id="detail-not-found" role="status">
          <span className="not-found-mark" aria-hidden="true">
            <Icon name="alert-triangle" />
          </span>
          <h2>Game tidak ditemukan</h2>
          <p>
            Detail game ini tidak tersedia. Game mungkin sudah dihapus dari katalog atau tautannya tidak lagi berlaku.
          </p>
        </div>
      </section>
    );
  }

  // Format fields based on source
  const isFromRecommender = selectedGame.source === 'recommender';

  const scoreText = isFromLibrary ? selectedGame.price : `${selectedGame.score}%`;
  const formatOwnersNum = (n) =>
    n >= 1000000
      ? `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(n / 1000000)} jt`
      : `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(n / 1000)} rb`;

  const ownersText = isFromLibrary
    ? `${formatOwnersNum(Number(selectedGame.owners) || 0)} pemilik (estimasi)`
    : isFromRecommender
    ? `${selectedGame.owners} (estimasi)`
    : `${selectedGame.owners} (simulasi)`;

  const genreText = isFromLibrary
    ? (selectedGame.genreLabel || selectedGame.genre.toUpperCase())
    : selectedGame.genres.map(g => g.charAt(0).toUpperCase() + g.slice(1)).join(', ');

  const tagsList = isFromLibrary
    ? (selectedGame.tagLabels || selectedGame.tags)
    : (selectedGame.allTags || selectedGame.tags);

  // Hasil dari API punya AppID asli, jadi tautkan langsung ke halaman toko game tersebut
  const steamSearchUrl =
    (isFromRecommender || isFromLibrary) && selectedGame.appId
      ? `https://store.steampowered.com/app/${selectedGame.appId}`
      : `https://store.steampowered.com/search/?term=${encodeURIComponent(selectedGame.title)}`;

  const priceText =
    selectedGame.price === null || selectedGame.price === undefined
      ? '-'
      : Number(selectedGame.price) === 0
      ? 'Gratis'
      : `$${Number(selectedGame.price).toFixed(2)}`;

  return (
    <section className="game-detail-view" id="game-detail-view" aria-labelledby="detail-title">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <button
          type="button"
          className="edit-search-button back-results"
          id="back-to-results"
          onClick={handleBack}
        >
          <Icon name="arrow-left" /> <span>{backLabel}</span>
        </button>

        <a
          href={steamSearchUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-3.5 py-2 bg-[#20251c] hover:bg-[#2b3520] border border-[#4c6036] hover:border-[#8bb647] rounded-md text-[#d7f7a6] text-[11px] font-semibold transition-all shadow-sm"
        >
          <span>Buka di Toko Steam</span>
          <Icon name="external-link" width="12px" height="12px" />
        </a>
      </div>

      <div className="detail-layout" id="detail-layout">
        {/* Cover Art Presentation Card */}
        <div
          className={`relative min-h-[340px] rounded-lg flex flex-col items-center justify-center p-6 text-center select-none overflow-hidden border border-[#2d303a] shadow-inner ${selectedGame.artClass || 'game-art-one'}`}
          id="detail-art"
        >
          {/* Gambar header Steam (hanya untuk hasil rekomendasi) */}
          {isFromRecommender && selectedGame.headerImage && (
            <>
              <img
                src={selectedGame.headerImage}
                alt=""
                className="absolute inset-0 w-full h-full object-cover"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/10 pointer-events-none"></div>
            </>
          )}

          {/* Subtle concentric rings for game capsule aesthetic */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-30">
            <div className="w-56 h-56 rounded-full border border-white/20"></div>
            <div className="absolute w-72 h-72 rounded-full border border-white/10"></div>
          </div>

          {/* Steam Capsule Identifier */}
          <div className="absolute top-3.5 right-3.5 z-10 px-2 py-0.5 bg-black/40 backdrop-blur border border-white/5 rounded text-[8px] text-[#9a9ca8]">
            STEAM #{selectedGame.appId ?? selectedGame.id}
          </div>
        </div>

        {/* Game Information & Metrics */}
        <div className="detail-copy">
          <div className="flex items-center gap-2 mb-1">
            <span className="step-kicker">
              DETAIL RISET{' '}
              {!isFromRecommender && <span className="demo-pill">DATA REFERENSI</span>}
            </span>
          </div>

          <h2 id="detail-title">{selectedGame.title}</h2>

          <div className="detail-match">
            <span className="match-score">
              <dt>Similarity Score</dt>
              <strong id="detail-score">{scoreText}</strong>
            </span>
          </div>

          <div className="detail-tags" id="detail-tags">
            {tagsList.map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </div>

          {/* Meaningful Market Research Fact Cards */}
          <dl className="detail-facts">
            <div>
              <dt>Estimasi Pemilik</dt>
              <dd id="detail-owners">{ownersText}</dd>
            </div>
            <div>
              <dt>Developer & Studio</dt>
              <dd>{selectedGame.developer || 'RekDev Demo Studio'}</dd>
            </div>
            <div>
              <dt>Ulasan Steam</dt>
              <dd className="text-[#a8e858] font-medium flex items-center gap-1.5">
                <Icon name="star" width="12px" height="12px" />
                <span>{selectedGame.reviews || 'Sangat Positif (91% positif)'}</span>
              </dd>
            </div>
            <div>
              <dt>Tahun</dt>
              <dd>{selectedGame.year}</dd>
            </div>
            <div>
              <dt>{isFromRecommender ? 'Harga (USD)' : 'Platform Dukungan'}</dt>
              <dd>{isFromRecommender ? priceText : 'PC (Windows, macOS, Steam Deck)'}</dd>
            </div>
          </dl>
        </div>
      </div>

      <p className="detail-disclaimer" id="detail-disclaimer">
        {isFromRecommender
          ? 'Data berasal dari dataset Steam. Estimasi pemilik berupa rentang dan bukan angka penjualan pasti.'
          : 'Data pasar disimulasikan dari benchmark publik Steam sebagai bahan analisis & validasi ide game indie.'}
      </p>
    </section>
  );
}