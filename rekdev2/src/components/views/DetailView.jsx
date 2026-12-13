import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { Icon } from '../Icons';

export function BookmarkGlyph({ filled = false, size = 14 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
    </svg>
  );
}

export function DetailView() {
  const { navigateTo, selectedGame, detailSource, isLoggedIn, isBookmarked, toggleBookmark, bookmarkError } = useApp();
  const [savingBookmark, setSavingBookmark] = useState(false);

  const isFromLibrary = detailSource === 'library';
  const isFromAccount = detailSource === 'account';
  const backLabel = isFromAccount
    ? 'Kembali ke Profil'
    : isFromLibrary
    ? 'Kembali ke Jelajah Game'
    : 'Kembali ke hasil';

  const handleBack = () => {
    navigateTo(isFromAccount ? 'account' : isFromLibrary ? 'library' : 'results');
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

  // Data nyata dari API: hasil rekomendasi ('recommender') atau katalog ('catalog').
  // Hanya data contoh lama (CATALOG_GAMES) yang memakai tampilan "library" versi demo.
  const isRealData = selectedGame.source === 'recommender' || selectedGame.source === 'catalog';
  const isDemoLibrary = isFromLibrary && !isRealData;

  const priceText =
    selectedGame.price === null || selectedGame.price === undefined
      ? '-'
      : Number(selectedGame.price) === 0
      ? 'Gratis'
      : `$${Number(selectedGame.price).toFixed(2)}`;

  // Kotak angka besar: kemiripan (hasil rekomendasi), harga (katalog), atau harga demo
  const scoreText = isDemoLibrary
    ? selectedGame.price
    : selectedGame.source === 'catalog'
    ? priceText
    : `${selectedGame.score}%`;

  const ownersText = isDemoLibrary
    ? `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(selectedGame.owners >= 1000000 ? selectedGame.owners / 1000000 : selectedGame.owners / 1000)} ${selectedGame.owners >= 1000000 ? 'jt' : 'rb'} pemilik (data demo)`
    : isRealData
    ? `${selectedGame.owners} (estimasi)`
    : `${selectedGame.owners} (simulasi)`;

  const tagsList = (isDemoLibrary
    ? (selectedGame.tagLabels || selectedGame.tags)
    : (selectedGame.allTags || selectedGame.tags)) || [];

  const badgeText = isDemoLibrary
    ? (selectedGame.genreLabel || selectedGame.genre)
    : isRealData
    ? (selectedGame.genres && selectedGame.genres[0]) || 'STEAM GAME'
    : selectedGame.mode || 'STEAM GAME';

  // Data nyata punya AppID asli, jadi tautkan langsung ke halaman toko game tersebut
  const steamSearchUrl =
    isRealData && selectedGame.appId
      ? `https://store.steampowered.com/app/${selectedGame.appId}`
      : `https://store.steampowered.com/search/?term=${encodeURIComponent(selectedGame.title)}`;

  const bookmarked = isBookmarked(selectedGame);

  const handleBookmark = async () => {
    if (!isLoggedIn) {
      navigateTo('account');
      return;
    }
    setSavingBookmark(true);
    await toggleBookmark(selectedGame);
    setSavingBookmark(false);
  };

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

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            id="bookmark-toggle"
            aria-pressed={bookmarked}
            disabled={savingBookmark}
            title={isLoggedIn ? undefined : 'Masuk untuk menyimpan bookmark'}
            onClick={handleBookmark}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-[11px] font-semibold transition-all shadow-sm cursor-pointer border ${
              bookmarked
                ? 'bg-[#2b3520] border-[#8bb647] text-[#c7f36b]'
                : 'bg-[#22252e] hover:bg-[#2b303d] border-[#30333d] text-[#f4f3f8]'
            } ${savingBookmark ? 'opacity-60' : ''}`}
          >
            <BookmarkGlyph filled={bookmarked} />
            <span>{bookmarked ? 'Tersimpan' : 'Bookmark'}</span>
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
      </div>

      {bookmarkError && (
        <p className="text-[11px] text-[#ff9da7] mb-3 mt-0" role="alert" id="bookmark-error">{bookmarkError}</p>
      )}

      <div className="detail-layout" id="detail-layout">
        {/* Cover Art Presentation Card */}
        <div
          className={`relative min-h-[340px] rounded-lg flex flex-col items-center justify-center p-6 text-center select-none overflow-hidden border border-[#2d303a] shadow-inner ${selectedGame.artClass || 'game-art-one'}`}
          id="detail-art"
        >
          {/* Gambar header Steam (hanya untuk hasil rekomendasi) */}
          {isRealData && selectedGame.headerImage && (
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

          {/* Top Genre Badge */}
          <div className="absolute top-3.5 left-3.5 z-10 px-2.5 py-1 bg-[#151820]/80 backdrop-blur-md border border-white/10 rounded text-[9px] font-semibold text-[#e4e4eb] tracking-wide">
            {badgeText}
          </div>

          {/* Steam Capsule Identifier */}
          <div className="absolute top-3.5 right-3.5 z-10 px-2 py-0.5 bg-black/40 backdrop-blur border border-white/5 rounded text-[8px] text-[#9a9ca8]">
            STEAM #{selectedGame.appId ?? selectedGame.id}
          </div>

          {/* Centered Art Icon */}
          <div className="relative z-10 w-20 h-20 rounded-2xl bg-black/25 backdrop-blur-sm border border-white/15 flex items-center justify-center text-[#f4f3f8] mb-3.5 shadow-xl">
            <Icon name={selectedGame.artIcon || 'sparkle'} width="38px" height="38px" />
          </div>

          {/* Stylized Typography */}
          <h3 className="relative z-10 font-display font-bold text-lg tracking-wider text-white/95 uppercase m-0 leading-tight drop-shadow-md">
            {selectedGame.artText ? selectedGame.artText.replace('\n', ' ') : selectedGame.title}
          </h3>

          <span className="relative z-10 text-[9px] text-white/70 tracking-widest mt-1 uppercase font-medium">
            {selectedGame.developer || 'Indie Game Reference'}
          </span>
        </div>

        {/* Game Information & Metrics */}
        <div className="detail-copy">
          <div className="flex items-center gap-2 mb-1">
            <span className="step-kicker">
              DETAIL RISET{' '}
              {!isRealData && <span className="demo-pill">DATA REFERENSI</span>}
            </span>
          </div>

          <h2 id="detail-title">{selectedGame.title}</h2>

          <div className="detail-match">
            <span className="match-score">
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
              <dt>{isRealData ? 'Harga (USD)' : 'Platform Dukungan'}</dt>
              <dd>{isRealData ? priceText : 'PC (Windows, macOS, Steam Deck)'}</dd>
            </div>
          </dl>
        </div>
      </div>

      <p className="detail-disclaimer" id="detail-disclaimer">
        {isRealData
          ? 'Data berasal dari dataset Steam. Estimasi pemilik berupa rentang dan bukan angka penjualan pasti.'
          : 'Data pasar disimulasikan dari benchmark publik Steam sebagai bahan analisis & validasi ide game indie.'}
      </p>
    </section>
  );
}

