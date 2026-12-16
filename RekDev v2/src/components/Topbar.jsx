import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { fetchCatalog, formatPrice } from '../lib/catalog';
import { Icon } from './Icons';
import { FeedbackModal } from './modals/FeedbackModal';

export function Topbar() {
  const {
    currentView,
    detailSource,
    navigateTo,
    updateLogs,
    selectedGame,
    searchHistory,
    clearSearchHistory,
    setSelectedGenres,
    setSelectedTags,
    setDescription
  } = useApp();

  const [showNotifications, setShowNotifications] = useState(false);
  const [readIds, setReadIds] = useState([]);
  const notifRef = useRef(null);

  const [showHistory, setShowHistory] = useState(false);
  const historyRef = useRef(null);

  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);

  // Quick Search: mengambil data langsung dari rekdev-api (/games)
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [isSearchingApi, setIsSearchingApi] = useState(false);
  const [searchError, setSearchError] = useState('');
  const searchRef = useRef(null);

  const formatTimeAgo = (dateStr) => {
    if (!dateStr) return 'Baru saja';
    const diffMs = Date.now() - new Date(dateStr).getTime();
    if (isNaN(diffMs)) return 'Baru saja';
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return 'Baru saja';
    if (diffMin < 60) return `${diffMin} mnt lalu`;
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return `${diffHour} jam lalu`;
    const diffDay = Math.floor(diffHour / 24);
    return `${diffDay} hari lalu`;
  };

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setIsSearchingApi(false);
      setSearchError('');
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setIsSearchingApi(true);
      setSearchError('');
      fetchCatalog({ q, sort: 'popular', page: 1, page_size: 6 }, controller.signal)
        .then((res) => {
          setSearchResults((res.items || []).map((item) => ({ ...item, source: 'catalog' })));
          setIsSearchingApi(false);
        })
        .catch((err) => {
          if (err.name === 'AbortError') return;
          setSearchResults([]);
          setSearchError(err.message || 'Gagal terhubung ke rekdev-api.');
          setIsSearchingApi(false);
        });
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  const handleSelectGame = (game) => {
    navigateTo('detail', {
      game,
      source: 'library'
    });
    setSearchQuery('');
    setIsSearchOpen(false);
  };

  const handleRestoreSearch = (item) => {
    if (item.genres && Array.isArray(item.genres)) {
      setSelectedGenres(item.genres);
    }
    if (item.tags && Array.isArray(item.tags)) {
      setSelectedTags(item.tags);
    }
    if (item.description) {
      setDescription(item.description);
    }
    setShowHistory(false);
    navigateTo('search');
  };

  const notifications = useMemo(() => {
    if (updateLogs && updateLogs.length > 0) {
      return updateLogs.slice(0, 5).map((log) => {
        let title = 'Pembaruan Data';
        let targetView = 'library';

        if (log.action === 'INSERT_GAME') {
          title = 'Game Baru Ditambahkan';
          targetView = 'library';
        } else if (log.action === 'UPDATE_GAME') {
          title = 'Data Game Diperbarui';
          targetView = 'library';
        } else if (log.action === 'DELETE_GAME') {
          title = 'Game Dihapus dari Katalog';
          targetView = 'manage';
        } else if (log.action === 'SEED_INITIAL_DATA') {
          title = 'Inisialisasi Data Game';
          targetView = 'library';
        }

        return {
          id: log.id,
          title,
          desc: log.notes || `Aksi ${log.action} oleh ${log.admin_id || 'Admin'}`,
          time: formatTimeAgo(log.created_at),
          unread: !readIds.includes(log.id),
          targetView
        };
      });
    }

    return [
      {
        id: 'welcome',
        title: 'Selamat Datang di RekDev',
        desc: 'Mulai cari referensi game yang sejalan dengan ide game impianmu.',
        time: 'Baru saja',
        unread: !readIds.includes('welcome'),
        targetView: 'search'
      }
    ];
  }, [updateLogs, readIds]);

  const unreadCount = notifications.filter((n) => n.unread).length;

  const markAllRead = () => {
    setReadIds(notifications.map((n) => n.id));
  };

  useEffect(() => {
    function handleClickOutside(event) {
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setShowNotifications(false);
      }
      if (historyRef.current && !historyRef.current.contains(event.target)) {
        setShowHistory(false);
      }
      if (searchRef.current && !searchRef.current.contains(event.target)) {
        setIsSearchOpen(false);
      }
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setShowNotifications(false);
        setShowHistory(false);
        setIsSearchOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const getBreadcrumbTitle = () => {
    switch (currentView) {
      case 'search':
        return 'Cari game';
      case 'results':
        return 'Hasil rekomendasi';
      case 'detail':
        return selectedGame?.title || 'Detail game';
      case 'dashboard':
        return 'Analisis pasar';
      case 'library':
        return 'Jelajah game';
      case 'manage':
        return 'Kelola data';
      case 'account':
        return 'Akun & Profil';
      default:
        return 'Cari game';
    }
  };

  return (
    <header className="topbar">
      <nav className="topbar-left" aria-label="Breadcrumb">
        <button
          type="button"
          className="topbar-crumb-link"
          onClick={() => navigateTo('search')}
          title="Ke halaman utama riset"
        >
          RekDev
        </button>

        <span className="topbar-crumb-slash">/</span>

        {currentView === 'detail' ? (
          <>
            <button
              type="button"
              className="topbar-crumb-link"
              onClick={() => {
                if (detailSource === 'results') {
                  navigateTo('results');
                } else if (detailSource === 'search') {
                  navigateTo('search');
                } else if (detailSource === 'account') {
                  navigateTo('account', { accountSection: 'bookmarks' });
                } else {
                  navigateTo('library');
                }
              }}
            >
              {detailSource === 'results'
                ? 'Hasil rekomendasi'
                : detailSource === 'search'
                ? 'Cari game'
                : detailSource === 'account'
                ? 'Akun & Profil'
                : 'Jelajah game'}
            </button>
            <span className="topbar-crumb-slash">/</span>
            <strong className="topbar-crumb-current truncate max-w-[180px]">
              {selectedGame?.title || 'Detail game'}
            </strong>
          </>
        ) : currentView === 'results' ? (
          <>
            <button
              type="button"
              className="topbar-crumb-link"
              onClick={() => navigateTo('search')}
              title="Kembali ke formulir riset ide"
            >
              Cari game
            </button>
            <span className="topbar-crumb-slash">/</span>
            <strong className="topbar-crumb-current">Hasil rekomendasi</strong>
          </>
        ) : (
          <strong className="topbar-crumb-current">{getBreadcrumbTitle()}</strong>
        )}
      </nav>

      <div className="topbar-center" ref={searchRef}>
        <div className="topbar-search-form">
          <span className="topbar-search-icon" aria-hidden="true">
            <Icon name="search" width="13px" height="13px" />
          </span>

          <input
            type="text"
            className="topbar-search-input"
            placeholder="Cari judul game (contoh: Willow Harbor, Emberfall)..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setIsSearchOpen(true);
            }}
            onFocus={() => {
              if (searchQuery.trim().length >= 2) setIsSearchOpen(true);
            }}
            aria-label="Cari judul game di katalog"
          />

          {searchQuery && (
            <button
              type="button"
              className="topbar-search-clear"
              onClick={() => {
                setSearchQuery('');
                setIsSearchOpen(false);
              }}
              title="Hapus pencarian"
            >
              <Icon name="x" width="12px" height="12px" />
            </button>
          )}

          {isSearchOpen && searchQuery.trim().length >= 2 && (
            <div className="topbar-search-dropdown animate-in fade-in slide-in-from-top-1 duration-150">
              <div className="topbar-dropdown-header">
                <span>
                  {isSearchingApi ? 'Mencari di katalog...' : `Hasil Katalog (${searchResults.length})`}
                </span>
                <span className="text-[9px] text-[#787b8c]">Klik untuk lihat detail</span>
              </div>

              {searchResults.length > 0 ? (
                <div className="topbar-search-results">
                  {searchResults.map((game) => {
                    const displayTitle = game.name || game.title || 'Untitled Game';
                    const displayGenre = (game.genres && game.genres[0]) || game.genre || 'Game';
                    const displayPrice =
                      game.source === 'catalog'
                        ? formatPrice(game.price)
                        : typeof game.price === 'number'
                        ? `$${game.price}`
                        : game.price || 'Gratis';

                    return (
                      <button
                        key={game.id}
                        type="button"
                        className="topbar-search-item"
                        onClick={() => handleSelectGame(game)}
                      >
                        <div className="topbar-item-art">
                          {game.artInitial || displayTitle.charAt(0).toUpperCase()}
                        </div>
                        <div className="topbar-item-info">
                          <strong className="topbar-item-title">{displayTitle}</strong>
                          <span className="topbar-item-sub">
                            {displayGenre} &middot; {displayPrice}
                          </span>
                        </div>
                        <span className="topbar-item-arrow">
                          <Icon name="arrow-right" width="11px" height="11px" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : searchError ? (
                <div className="topbar-empty-search">
                  {searchError}
                </div>
              ) : !isSearchingApi ? (
                <div className="topbar-empty-search">
                  Tidak ada game yang cocok dengan &ldquo;{searchQuery}&rdquo;
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>

      <div className="topbar-right">
        <button
          type="button"
          className="topbar-feedback-btn"
          onClick={() => {
            setIsFeedbackOpen(true);
            setShowHistory(false);
            setShowNotifications(false);
          }}
          title="Kirim saran fitur atau laporkan kendala sistem"
        >
          <span>Beri Masukan</span>
        </button>

        <div className="relative" ref={historyRef}>
          <button
            className={`icon-button transition-colors ${showHistory ? 'border-[#c7f36b] text-[#c7f36b]' : ''}`}
            aria-label="Riwayat riset ide"
            type="button"
            onClick={() => {
              setShowHistory((prev) => !prev);
              setShowNotifications(false);
            }}
            title="Riwayat riset ide sebelumnya"
          >
            <Icon name="history" />
            {searchHistory && searchHistory.length > 0 && (
              <span className="topbar-history-indicator"></span>
            )}
          </button>

          {showHistory && (
            <div className="topbar-popover animate-in fade-in slide-in-from-top-2 duration-150">
              <div className="topbar-popover-header">
                <div className="flex items-center gap-2">
                  <Icon name="history" width="13px" height="13px" className="text-[#c7f36b]" />
                  <span className="font-display font-semibold text-xs text-[#f4f3f8]">
                    Riwayat Riset Ide
                  </span>
                </div>
                {searchHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={clearSearchHistory}
                    className="text-[10px] text-[#ff9da7] hover:underline cursor-pointer bg-transparent border-0 p-0"
                    title="Kosongkan riwayat"
                  >
                    Hapus
                  </button>
                )}
              </div>

              {searchHistory.length > 0 ? (
                <div className="divide-y divide-[#252833] max-h-72 overflow-y-auto">
                  {searchHistory.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleRestoreSearch(item)}
                      className="w-full p-3 text-left hover:bg-[#20242e] transition-colors cursor-pointer flex flex-col gap-1 border-0 bg-transparent"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold text-[#c7f36b] truncate">
                          {item.genres?.join(', ') || 'Genre umum'}
                        </span>
                        <span className="text-[8px] text-[#707380] shrink-0">
                          {formatTimeAgo(item.timestamp)}
                        </span>
                      </div>
                      <p className="text-[10px] text-[#b6b8c4] line-clamp-2 m-0 leading-relaxed">
                        &ldquo;{item.description}&rdquo;
                      </p>
                      {item.tags && item.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-0.5">
                          {item.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="text-[8px] px-1.5 py-0.2 rounded bg-[#1c202a] text-[#8e91a0] border border-[#2b303d]"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="p-4 text-center text-[10px] text-[#858794]">
                  Belum ada riwayat riset ide. Coba cari game serupa di halaman Cari game.
                </div>
              )}

              <div className="p-2 text-center border-t border-[#252833] bg-[#14161e]">
                <span className="text-[8px] text-[#707380]">
                  Klik salah satu item untuk memuat kembali parameter ide ke formulir
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="relative" ref={notifRef}>
          <button
            className={`icon-button transition-colors ${showNotifications ? 'border-[#c7f36b] text-[#c7f36b]' : ''}`}
            aria-label="Pemberitahuan aktivitas"
            type="button"
            onClick={() => {
              setShowNotifications((prev) => !prev);
              setShowHistory(false);
            }}
            title="Lihat 5 aktivitas terbaru"
          >
            <Icon name="bell" />
            {unreadCount > 0 && <span className="notification-dot"></span>}
          </button>

          {showNotifications && (
            <div className="topbar-popover animate-in fade-in slide-in-from-top-2 duration-150">
              <div className="topbar-popover-header">
                <div className="flex items-center gap-2">
                  <span className="font-display font-semibold text-xs text-[#f4f3f8]">
                    5 Update Terbaru
                  </span>
                  {unreadCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#302a48] text-[#c7b7ff] text-[9px] font-bold">
                      {unreadCount} baru
                    </span>
                  )}
                </div>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllRead}
                    className="text-[10px] text-[#c7f36b] hover:underline cursor-pointer bg-transparent border-0 p-0"
                  >
                    Tandai dibaca
                  </button>
                )}
              </div>

              <div className="divide-y divide-[#252833] max-h-80 overflow-y-auto">
                {notifications.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => {
                      if (item.targetView) navigateTo(item.targetView);
                      setShowNotifications(false);
                      setReadIds((prev) => [...prev, item.id]);
                    }}
                    className={`p-3 hover:bg-[#20242e] transition-colors cursor-pointer flex gap-3 items-start ${
                      item.unread ? 'bg-[#1b2029]' : ''
                    }`}
                  >
                    <div
                      className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 bg-[#c7f36b]"
                      style={{ opacity: item.unread ? 1 : 0.2 }}
                    ></div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <strong className="text-[11px] font-semibold text-[#eeeef3] truncate">
                          {item.title}
                        </strong>
                        <span className="text-[9px] text-[#707380] shrink-0">
                          {item.time}
                        </span>
                      </div>
                      <p className="text-[10px] text-[#9a9ca8] leading-relaxed m-0">
                        {item.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-2 text-center border-t border-[#252833] bg-[#14161e]">
                <span className="text-[8px] text-[#707380]">
                  Aktivitas tersinkronisasi otomatis dari database Supabase
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      <FeedbackModal
        isOpen={isFeedbackOpen}
        onClose={() => setIsFeedbackOpen(false)}
      />
    </header>
  );
}
