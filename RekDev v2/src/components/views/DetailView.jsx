import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { Icon } from '../Icons';

export function DetailView() {
  const {
    navigateTo,
    selectedGame,
    detailSource,
    isLoggedIn,
    setRouteGuardFeedback,
    isBookmarked,
    isBookmarkPending,
    toggleBookmark
  } = useApp();
  const [imageFailed, setImageFailed] = useState(false);
  const [bookmarkFeedback, setBookmarkFeedback] = useState({ type: '', text: '' });

  useEffect(() => {
    setImageFailed(false);
    setBookmarkFeedback({ type: '', text: '' });
  }, [selectedGame?.id, selectedGame?.appId, selectedGame?.headerImage]);

  const isFromLibrary = detailSource === 'library';
  const isFromSearch = detailSource === 'search';
  const isFromAccount = detailSource === 'account';
  const backLabel = isFromLibrary
    ? 'Kembali ke Jelajah Game'
    : isFromSearch
    ? 'Kembali ke Cari Game'
    : isFromAccount
    ? 'Kembali ke Akun'
    : 'Kembali ke hasil';

  const handleBack = () => {
    if (isFromLibrary) {
      navigateTo('library');
    } else if (isFromSearch) {
      navigateTo('search');
    } else if (isFromAccount) {
      navigateTo('account', { accountSection: 'bookmarks' });
    } else {
      navigateTo('results');
    }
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
  const isRealData = selectedGame.source === 'recommender' || selectedGame.source === 'catalog';
  const isDemoLibrary = (isFromLibrary || isFromAccount) && !isRealData;
  const showHeaderImage = Boolean(isRealData && selectedGame.headerImage && !imageFailed);

  const bookmarked = isBookmarked(selectedGame);
  const bookmarkPending = isBookmarkPending(selectedGame);

  const handleBookmarkToggle = async () => {
    if (!isLoggedIn) {
      navigateTo('account');
      setRouteGuardFeedback(
        'Silakan masuk terlebih dahulu untuk menyimpan bookmark game ke akun Anda.'
      );
      return;
    }

    setBookmarkFeedback({ type: '', text: '' });
    const res = await toggleBookmark(selectedGame);

    if (res.requiresAuth) {
      navigateTo('account');
      setRouteGuardFeedback(
        'Silakan masuk terlebih dahulu untuk menyimpan bookmark game ke akun Anda.'
      );
      return;
    }

    if (!res.success) {
      if (!res.pending && res.error) {
        setBookmarkFeedback({ type: 'error', text: res.error });
      }
      return;
    }

    setBookmarkFeedback({
      type: 'success',
      text: res.bookmarked
        ? 'Game berhasil dimasukkan ke bookmark.'
        : 'Game dihapus dari bookmark.'
    });
  };

  const priceText =
    selectedGame.price === null || selectedGame.price === undefined
      ? '-'
      : typeof selectedGame.price === 'string' && selectedGame.price.startsWith('$')
      ? selectedGame.price
      : Number(selectedGame.price) === 0
      ? 'Gratis'
      : Number.isNaN(Number(selectedGame.price))
      ? String(selectedGame.price)
      : `$${Number(selectedGame.price).toFixed(2)}`;

  const scoreText = isDemoLibrary
    ? priceText
    : selectedGame.source === 'catalog' || (isFromAccount && isRealData)
    ? priceText
    : `${selectedGame.score ?? selectedGame.similarity ?? 0}%`;

  const scoreLabel =
    isDemoLibrary || selectedGame.source === 'catalog' || (isFromAccount && isRealData)
      ? 'harga acuan'
      : 'kemiripan dengan idemu';

  const ownersText = isDemoLibrary
    ? `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(
        selectedGame.owners >= 1000000 ? selectedGame.owners / 1000000 : selectedGame.owners / 1000
      )} ${selectedGame.owners >= 1000000 ? 'jt' : 'rb'} pemilik`
    : isRealData
    ? `${selectedGame.owners} (estimasi)`
    : `${selectedGame.owners}`;

  const genreText = isDemoLibrary
    ? selectedGame.genreLabel || (selectedGame.genre || '').toUpperCase()
    : (selectedGame.genres || []).length > 0
    ? selectedGame.genres.map((g) => g.charAt(0).toUpperCase() + g.slice(1)).join(', ')
    : selectedGame.genreLabel || '-';

  const tagsList =
    (isDemoLibrary
      ? selectedGame.tagLabels || selectedGame.tags
      : selectedGame.allTags || selectedGame.tags) || [];

  const badgeText = isDemoLibrary
    ? selectedGame.genreLabel || selectedGame.genre
    : isRealData
    ? (selectedGame.genres && selectedGame.genres[0]) || 'STEAM GAME'
    : selectedGame.mode || 'STEAM GAME';

  const steamSearchUrl =
    isRealData && selectedGame.appId
      ? `https://store.steampowered.com/app/${selectedGame.appId}`
      : `https://store.steampowered.com/search/?term=${encodeURIComponent(selectedGame.title)}`;

  return (
    <section className="game-detail-view" id="game-detail-view" aria-labelledby="detail-title">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <button
          type="button"
          className="edit-search-button back-results"
          id="back-to-results"
          style={{ marginBottom: 0 }}
          onClick={handleBack}
        >
          <Icon name="arrow-left" /> <span>{backLabel}</span>
        </button>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            id="bookmark-toggle-btn"
            className={`detail-bookmark-btn ${bookmarked ? 'bookmarked' : ''}`}
            onClick={handleBookmarkToggle}
            disabled={bookmarkPending}
            aria-pressed={bookmarked}
            title={bookmarked ? 'Klik untuk menghapus dari bookmark' : 'Simpan game ini ke bookmark akun'}
          >
            <Icon name={bookmarked ? 'bookmark-filled' : 'bookmark'} width="13px" height="13px" />
            <span>
              {bookmarkPending
                ? bookmarked
                  ? 'Menghapus...'
                  : 'Menyimpan...'
                : bookmarked
                ? 'Tersimpan di Bookmark'
                : 'Masukan Bookmark'}
            </span>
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

      {bookmarkFeedback.text && (
        <div
          className={`detail-bookmark-feedback ${bookmarkFeedback.type}`}
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center gap-2">
            <Icon
              name={bookmarkFeedback.type === 'error' ? 'alert-triangle' : 'check'}
              width="13px"
              height="13px"
            />
            <span>{bookmarkFeedback.text}</span>
          </div>

          {bookmarkFeedback.type === 'success' && bookmarked && (
            <button
              type="button"
              className="acc-inline-link"
              onClick={() => navigateTo('account', { accountSection: 'bookmarks' })}
            >
              <span>Lihat di Akun</span>
              <Icon name="arrow-right" width="12px" height="12px" />
            </button>
          )}
        </div>
      )}

      <div className="detail-layout" id="detail-layout">
        <div className="detail-media">
          <div
            className={`detail-art relative rounded-lg flex flex-col items-center justify-center p-6 text-center select-none overflow-hidden border border-[#2d303a] shadow-inner ${selectedGame.artClass || 'game-art-one'}`}
            id="detail-art"
          >
            {showHeaderImage ? (
              <>
                <img
                  src={selectedGame.headerImage}
                  alt={selectedGame.title}
                  className="absolute inset-0 w-full h-full object-cover"
                  onError={() => setImageFailed(true)}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/25 pointer-events-none"></div>
              </>
            ) : (
              <>
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-30">
                  <div className="w-44 h-44 rounded-full border border-white/20"></div>
                  <div className="absolute w-60 h-60 rounded-full border border-white/10"></div>
                </div>

                <div className="relative z-10 w-16 h-16 rounded-2xl bg-black/25 backdrop-blur-sm border border-white/15 flex items-center justify-center text-[#f4f3f8] mb-2.5 shadow-xl">
                  <Icon name={selectedGame.artIcon || 'sparkle'} width="32px" height="32px" />
                </div>

                <h3 className="relative z-10 font-display font-bold text-base tracking-wider text-white/95 uppercase m-0 leading-tight drop-shadow-md">
                  {selectedGame.artText ? selectedGame.artText.replace('\n', ' ') : selectedGame.title}
                </h3>

                <span className="relative z-10 text-[9px] text-white/70 tracking-widest mt-1 uppercase font-medium">
                  {selectedGame.developer || 'Indie Game Reference'}
                </span>
              </>
            )}

            <div className="absolute top-3 left-3 z-10 px-2.5 py-1 bg-[#151820]/80 backdrop-blur-md border border-white/10 rounded text-[9px] font-semibold text-[#e4e4eb] tracking-wide">
              {badgeText}
            </div>

            <div className="absolute top-3 right-3 z-10 px-2 py-0.5 bg-black/50 backdrop-blur border border-white/10 rounded text-[8px] text-[#c5c7d2]">
              STEAM #{selectedGame.appId ?? selectedGame.id}
            </div>
          </div>

          <dl className="detail-facts">
            <div>
              <dt>Genre Utama</dt>
              <dd id="detail-genres">{genreText}</dd>
            </div>
            <div>
              <dt>Estimasi Pemilik</dt>
              <dd id="detail-owners">{ownersText}</dd>
            </div>
            <div>
              <dt>Developer &amp; Studio</dt>
              <dd>{selectedGame.developer || 'RekDev Studio'}</dd>
            </div>
            <div>
              <dt>Ulasan Steam</dt>
              <dd className="text-[#a8e858] font-medium flex items-center gap-1.5">
                <Icon name="star" width="12px" height="12px" />
                <span>{selectedGame.reviews || 'Belum ada data ulasan'}</span>
              </dd>
            </div>
            <div>
              <dt>Tahun &amp; Status Rilis</dt>
              <dd>{selectedGame.year && selectedGame.year !== '-' ? `${selectedGame.year} · Rilis Penuh` : '-'}</dd>
            </div>
            <div>
              <dt>{isRealData ? 'Harga (USD)' : 'Platform Dukungan'}</dt>
              <dd>{isRealData ? priceText : 'PC (Windows, macOS, Steam Deck)'}</dd>
            </div>
          </dl>
        </div>

        <div className="detail-copy">
          <div className="flex items-center gap-2 mb-1">
            <span className="step-kicker">DETAIL RISET</span>
          </div>

          <h2 id="detail-title">{selectedGame.title}</h2>

          <div className="detail-match">
            <span className="match-score">
              <strong id="detail-score">{scoreText}</strong>
              <span id="detail-score-label">{scoreLabel}</span>
            </span>
            <p id="detail-description">
              {selectedGame.fullDescription || selectedGame.description || 'Deskripsi belum tersedia.'}
            </p>
          </div>

          <div className="detail-tags" id="detail-tags">
            {tagsList.map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </div>
        </div>
      </div>

      <p className="detail-disclaimer" id="detail-disclaimer">
        {isRealData
          ? 'Data berasal dari dataset Steam. Estimasi pemilik berupa rentang dan bukan angka penjualan pasti.'
          : 'Data pasar bersumber dari benchmark publik Steam sebagai bahan analisis & validasi ide game indie.'}
      </p>
    </section>
  );
}
