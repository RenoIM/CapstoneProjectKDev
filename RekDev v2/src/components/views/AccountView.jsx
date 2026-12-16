import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { Icon } from '../Icons';
import { supabase } from '../../lib/supabase';
import { hashPassword } from '../../utils/crypto';
import { formatPrice } from '../../lib/catalog';

const FEEDBACK_TYPE_LABELS = {
  suggestion: 'Saran Fitur',
  issue: 'Lapor Isu',
  general: 'Ulasan'
};

function BookmarkThumb({ game, title }) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [game?.headerImage]);

  const showImage = Boolean(game?.headerImage) && !imageFailed;

  return (
    <div className={`acc-bookmark-thumb ${game?.artClass || 'game-art-one'}`}>
      {showImage ? (
        <img
          src={game.headerImage}
          alt={title}
          loading="lazy"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <div className="acc-bookmark-thumb-fallback">
          <Icon name={game?.artIcon || 'sparkle'} width="20px" height="20px" />
          <span>{title.slice(0, 14)}</span>
        </div>
      )}
    </div>
  );
}

function formatShortDate(iso) {
  if (!iso) return '-';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '-';
  return parsed.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

export function AccountView() {
  const {
    login,
    logout,
    isLoggedIn,
    role,
    userEmail,
    userName,
    updateUserName,
    routeGuardFeedback,
    setRouteGuardFeedback,
    navigateTo,
    searchHistory,
    setSelectedGenres,
    setSelectedTags,
    setDescription,
    setSearchSummary,
    accountSection,
    setAccountSection,
    bookmarks,
    isLoadingBookmarks,
    bookmarksError,
    fetchBookmarks,
    removeBookmark,
    isBookmarkPending
  } = useApp();

  const [activePanel, setActivePanel] = useState('login');
  const [bookmarkSearch, setBookmarkSearch] = useState('');

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginFeedback, setLoginFeedback] = useState('');
  const [loginFeedbackState, setLoginFeedbackState] = useState('');

  const [signupName, setSignupName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupConfirmPassword, setSignupConfirmPassword] = useState('');
  const [signupFeedback, setSignupFeedback] = useState('');
  const [signupFeedbackState, setSignupFeedbackState] = useState('error');

  const [profileName, setProfileName] = useState(userName || '');
  const [profileStatus, setProfileStatus] = useState({ type: '', text: '' });
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordStatus, setPasswordStatus] = useState({ type: '', text: '' });
  const [isSavingPassword, setIsSavingPassword] = useState(false);

  const [dbHistory, setDbHistory] = useState([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  const [userFeedbacks, setUserFeedbacks] = useState([]);
  const [isLoadingFeedback, setIsLoadingFeedback] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');

  useEffect(() => {
    setProfileName(userName || (role === 'admin' ? 'Administrator' : 'Developer'));
    setProfileStatus({ type: '', text: '' });
    setPasswordStatus({ type: '', text: '' });
  }, [userName, userEmail, role, isLoggedIn]);

  const loadUserHistory = useCallback(async () => {
    if (!isLoggedIn || !userEmail) return;
    setIsLoadingHistory(true);
    try {
      const { data, error } = await supabase
        .from('search_history')
        .select('*')
        .eq('user_email', userEmail)
        .order('created_at', { ascending: false })
        .limit(8);

      if (error) {
        setDbHistory([]);
        return;
      }
      setDbHistory(Array.isArray(data) ? data : []);
    } catch {
      setDbHistory([]);
    } finally {
      setIsLoadingHistory(false);
    }
  }, [isLoggedIn, userEmail]);

  const loadUserFeedbacks = useCallback(async () => {
    if (!isLoggedIn || !userEmail) return;
    setIsLoadingFeedback(true);
    setFeedbackError('');
    try {
      const { data, error } = await supabase
        .from('feedback')
        .select('*')
        .eq('user_email', userEmail)
        .order('created_at', { ascending: false })
        .limit(8);

      if (error) throw error;
      setUserFeedbacks(Array.isArray(data) ? data : []);
    } catch (err) {
      setUserFeedbacks([]);
      setFeedbackError(err?.message || 'Gagal memuat riwayat masukan.');
    } finally {
      setIsLoadingFeedback(false);
    }
  }, [isLoggedIn, userEmail]);

  useEffect(() => {
    if (isLoggedIn) {
      loadUserHistory();
      loadUserFeedbacks();
    }
  }, [isLoggedIn, loadUserHistory, loadUserFeedbacks]);

  const combinedHistory = useMemo(() => {
    const merged = [];
    const seen = new Set();

    const pushItem = (entry) => {
      const desc = (entry?.description || '').trim();
      const genres = Array.isArray(entry?.genres) ? entry.genres : [];
      const tags = Array.isArray(entry?.tags) ? entry.tags : [];
      const key = `${genres.join(',')}|${tags.join(',')}|${desc}`;
      if (!desc || seen.has(key)) return;
      seen.add(key);
      merged.push({
        id: entry.id || key,
        genres,
        tags,
        description: desc,
        date: entry.created_at || entry.timestamp || ''
      });
    };

    dbHistory.forEach(pushItem);
    searchHistory.forEach(pushItem);
    return merged.slice(0, 6);
  }, [dbHistory, searchHistory]);

  const topGenre = useMemo(() => {
    const counts = new Map();
    combinedHistory.forEach((item) => {
      item.genres.forEach((g) => {
        counts.set(g, (counts.get(g) || 0) + 1);
      });
    });
    let best = '-';
    let bestCount = 0;
    counts.forEach((count, name) => {
      if (count > bestCount) {
        best = name;
        bestCount = count;
      }
    });
    return best;
  }, [combinedHistory]);

  const filteredBookmarks = useMemo(() => {
    const q = bookmarkSearch.trim().toLowerCase();
    if (!q) return bookmarks;
    return bookmarks.filter((bm) => {
      const game = bm?.game || {};
      const title = (game.title || game.name || '').toLowerCase();
      const developer = (game.developer || '').toLowerCase();
      const genres = Array.isArray(game.genres) ? game.genres.join(' ').toLowerCase() : '';
      const tags = Array.isArray(game.tags) ? game.tags.join(' ').toLowerCase() : '';
      return (
        title.includes(q) ||
        developer.includes(q) ||
        genres.includes(q) ||
        tags.includes(q)
      );
    });
  }, [bookmarks, bookmarkSearch]);

  const handleOpenBookmarkedGame = (bm) => {
    const game = bm?.game || {};
    navigateTo('detail', {
      game: {
        ...game,
        id: game.id ?? bm.app_id,
        appId: game.appId ?? bm.app_id,
        title: game.title || game.name || 'Untitled Game',
        name: game.name || game.title || 'Untitled Game',
        source: game.source || 'catalog'
      },
      source: 'account'
    });
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setRouteGuardFeedback('');

    const email = loginEmail.trim().toLowerCase();
    const pass = loginPassword;
    const hashedPass = await hashPassword(pass);

    try {
      const { data: dbUser } = await supabase
        .from('users')
        .select('*')
        .eq('email', email)
        .maybeSingle();

      if (dbUser && (dbUser.password === hashedPass || dbUser.password === pass)) {
        setLoginFeedbackState('success');
        setLoginFeedback(`Berhasil masuk sebagai ${dbUser.role === 'admin' ? 'Administrator' : 'Developer'}.`);
        login({ email: dbUser.email, role: dbUser.role || 'developer', name: dbUser.name || 'User' }, 'search');
        return;
      }

      if (email === 'admin@rekdev.id' && (pass === 'admin-demo' || hashedPass === 'admin-demo')) {
        setLoginFeedbackState('success');
        setLoginFeedback('Berhasil masuk sebagai Administrator.');
        login({ email: 'admin@rekdev.id', role: 'admin', name: 'Administrator' }, 'search');
        return;
      }

      if (email === 'developer@rekdev.id' && (pass === 'rekdev-demo' || hashedPass === 'rekdev-demo')) {
        setLoginFeedbackState('success');
        setLoginFeedback('Berhasil masuk sebagai Developer.');
        login({ email: 'developer@rekdev.id', role: 'developer', name: 'Developer' }, 'search');
        return;
      }

      setLoginFeedbackState('error');
      setLoginFeedback('Email atau kata sandi salah. Silakan periksa kembali.');
    } catch (err) {
      console.error('Login error:', err);
      if (email === 'admin@rekdev.id' && pass === 'admin-demo') {
        login({ email: 'admin@rekdev.id', role: 'admin', name: 'Administrator' }, 'search');
        return;
      }
      if (email === 'developer@rekdev.id' && pass === 'rekdev-demo') {
        login({ email: 'developer@rekdev.id', role: 'developer', name: 'Developer' }, 'search');
        return;
      }
      setLoginFeedbackState('error');
      setLoginFeedback('Terjadi kesalahan saat masuk. Coba lagi.');
    }
  };

  const handleSignupSubmit = async (e) => {
    e.preventDefault();
    if (!signupName.trim() || !signupEmail.trim() || !signupPassword) {
      setSignupFeedbackState('error');
      setSignupFeedback('Semua isian wajib diisi.');
      return;
    }
    if (signupPassword.length < 6) {
      setSignupFeedbackState('error');
      setSignupFeedback('Kata sandi minimal 6 karakter.');
      return;
    }
    if (signupPassword !== signupConfirmPassword) {
      setSignupFeedbackState('error');
      setSignupFeedback('Kata sandi belum sama.');
      return;
    }

    try {
      const email = signupEmail.trim().toLowerCase();

      const { data: existingUser } = await supabase
        .from('users')
        .select('id')
        .eq('email', email)
        .maybeSingle();

      if (existingUser) {
        setSignupFeedbackState('error');
        setSignupFeedback('Email ini sudah terdaftar. Silakan langsung masuk.');
        return;
      }

      const hashedPassword = await hashPassword(signupPassword);

      const { error } = await supabase
        .from('users')
        .insert([
          {
            name: signupName.trim(),
            email,
            password: hashedPassword,
            role: 'developer'
          }
        ])
        .select();

      if (error) throw error;

      setSignupFeedbackState('success');
      setSignupFeedback('Akun berhasil didaftarkan. Silakan masuk dengan email dan kata sandi Anda.');
      setSignupName('');
      setSignupEmail('');
      setSignupPassword('');
      setSignupConfirmPassword('');
    } catch (err) {
      console.error('Signup error:', err);
      setSignupFeedbackState('error');
      setSignupFeedback('Gagal mendaftar ke database. Pastikan tabel users sudah dibuat di Supabase.');
    }
  };

  const handleUpdateProfile = async (e) => {
    e.preventDefault();
    const trimmed = profileName.trim();
    if (trimmed.length < 2) {
      setProfileStatus({ type: 'error', text: 'Nama minimal 2 karakter.' });
      return;
    }

    setIsSavingProfile(true);
    setProfileStatus({ type: '', text: '' });

    try {
      const { data, error } = await supabase
        .from('users')
        .update({ name: trimmed })
        .eq('email', userEmail)
        .select('id, name');

      if (error) throw error;

      updateUserName(trimmed);
      setProfileStatus({
        type: 'success',
        text:
          Array.isArray(data) && data.length > 0
            ? 'Nama profil disimpan.'
            : 'Nama sesi diperbarui (akun bawaan tidak tercatat di tabel users).'
      });
    } catch (err) {
      setProfileStatus({
        type: 'error',
        text: err?.message || 'Gagal menyimpan perubahan nama.'
      });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleUpdatePassword = async (e) => {
    e.preventDefault();
    if (!currentPassword) {
      setPasswordStatus({ type: 'error', text: 'Masukkan kata sandi saat ini.' });
      return;
    }
    if (newPassword.length < 6) {
      setPasswordStatus({ type: 'error', text: 'Kata sandi baru minimal 6 karakter.' });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordStatus({ type: 'error', text: 'Konfirmasi kata sandi belum cocok.' });
      return;
    }

    setIsSavingPassword(true);
    setPasswordStatus({ type: '', text: '' });

    try {
      const { data: dbUser, error: fetchError } = await supabase
        .from('users')
        .select('id, password')
        .eq('email', userEmail)
        .maybeSingle();

      if (fetchError) throw fetchError;
      if (!dbUser) {
        setPasswordStatus({
          type: 'error',
          text: 'Akun bawaan belum terdaftar di tabel users Supabase.'
        });
        return;
      }

      const currentHash = await hashPassword(currentPassword);
      if (dbUser.password !== currentHash && dbUser.password !== currentPassword) {
        setPasswordStatus({ type: 'error', text: 'Kata sandi saat ini salah.' });
        return;
      }

      const nextHash = await hashPassword(newPassword);
      const { error: updateError } = await supabase
        .from('users')
        .update({ password: nextHash })
        .eq('id', dbUser.id);

      if (updateError) throw updateError;

      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordStatus({ type: 'success', text: 'Kata sandi berhasil diperbarui.' });
    } catch (err) {
      setPasswordStatus({
        type: 'error',
        text: err?.message || 'Gagal memperbarui kata sandi.'
      });
    } finally {
      setIsSavingPassword(false);
    }
  };

  const handleLoadHistoryToForm = (entry) => {
    setSelectedGenres(Array.isArray(entry.genres) ? entry.genres : []);
    setSelectedTags(Array.isArray(entry.tags) ? entry.tags : []);
    setDescription(entry.description || '');
    setSearchSummary('');
    navigateTo('search');
  };

  if (isLoggedIn) {
    const displayName = userName || (role === 'admin' ? 'Administrator' : 'Developer');
    const avatarInitial = displayName.trim().charAt(0).toUpperCase() || 'U';

    return (
      <section className="acc-stage" id="profile-view" aria-labelledby="profile-heading">
        <div className="acc-shell">
          <aside className="acc-rail">
            <div className="acc-rail-user">
              <div className={`acc-avatar ${role === 'admin' ? 'admin' : ''}`}>{avatarInitial}</div>
              <div className="acc-id-text">
                <h1 id="profile-heading">{displayName}</h1>
                <p className="acc-email">{userEmail}</p>
                <span className={`acc-role-badge ${role === 'admin' ? 'admin' : ''}`}>
                  {role === 'admin' ? 'Admin' : 'Developer'}
                </span>
              </div>
            </div>

            <nav className="acc-rail-nav" aria-label="Menu akun">
              <button
                type="button"
                className={`acc-rail-item ${accountSection === 'profile' ? 'active' : ''}`}
                onClick={() => setAccountSection('profile')}
              >
                <Icon name="user" width="14px" height="14px" />
                <span>Profil &amp; Identitas</span>
              </button>

              <button
                type="button"
                className={`acc-rail-item ${accountSection === 'security' ? 'active' : ''}`}
                onClick={() => setAccountSection('security')}
              >
                <Icon name="lock" width="14px" height="14px" />
                <span>Keamanan Sandi</span>
              </button>

              <button
                type="button"
                className={`acc-rail-item ${accountSection === 'bookmarks' ? 'active' : ''}`}
                onClick={() => setAccountSection('bookmarks')}
              >
                <Icon name="bookmark" width="14px" height="14px" />
                <span>Bookmark Game</span>
                <span className="acc-rail-count">{bookmarks.length}</span>
              </button>

              <button
                type="button"
                className={`acc-rail-item ${accountSection === 'history' ? 'active' : ''}`}
                onClick={() => setAccountSection('history')}
              >
                <Icon name="history" width="14px" height="14px" />
                <span>Riwayat Riset</span>
                <span className="acc-rail-count">{combinedHistory.length}</span>
              </button>

              <button
                type="button"
                className={`acc-rail-item ${accountSection === 'feedback' ? 'active' : ''}`}
                onClick={() => setAccountSection('feedback')}
              >
                <Icon name="message-square" width="14px" height="14px" />
                <span>Masukan Terkirim</span>
                <span className="acc-rail-count">{userFeedbacks.length}</span>
              </button>
            </nav>

            <div className="acc-rail-foot">
              {topGenre !== '-' && (
                <div className="acc-rail-meta">
                  <span>Fokus genre</span>
                  <strong>{topGenre}</strong>
                </div>
              )}

              <button type="button" className="acc-logout-btn" onClick={logout}>
                <Icon name="log-out" width="13px" height="13px" />
                <span>Keluar sesi</span>
              </button>
            </div>
          </aside>

          <div className="acc-body">
            {accountSection === 'profile' && (
              <div>
                <div className="acc-body-head">
                  <div>
                    <span className="step-kicker">PROFIL AKUN</span>
                    <h2>Identitas &amp; tampilan</h2>
                  </div>
                </div>

                <form className="acc-form" onSubmit={handleUpdateProfile} noValidate>
                  <div className="acc-readonly-row">
                    <span>Email akun</span>
                    <strong>{userEmail}</strong>
                  </div>

                  <div className="acc-readonly-row">
                    <span>Peran akun</span>
                    <strong>{role === 'admin' ? 'Administrator' : 'Developer'}</strong>
                  </div>

                  <label className="acc-field">
                    <span>Nama tampilan</span>
                    <input
                      type="text"
                      value={profileName}
                      onChange={(e) => {
                        setProfileName(e.target.value);
                        setProfileStatus({ type: '', text: '' });
                      }}
                      minLength={2}
                      maxLength={80}
                      placeholder="Nama tampilan"
                    />
                  </label>

                  {profileStatus.text && (
                    <p className={`acc-status ${profileStatus.type}`} role="status">
                      {profileStatus.text}
                    </p>
                  )}

                  <div className="acc-form-foot">
                    <button type="submit" className="acc-btn-primary" disabled={isSavingProfile}>
                      {isSavingProfile ? 'Menyimpan...' : 'Simpan nama'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {accountSection === 'security' && (
              <div>
                <div className="acc-body-head">
                  <div>
                    <span className="step-kicker">KEAMANAN</span>
                    <h2>Ubah kata sandi</h2>
                  </div>
                </div>

                <form className="acc-form" onSubmit={handleUpdatePassword} noValidate>
                  <label className="acc-field">
                    <span>Kata sandi saat ini</span>
                    <input
                      type="password"
                      value={currentPassword}
                      onChange={(e) => {
                        setCurrentPassword(e.target.value);
                        setPasswordStatus({ type: '', text: '' });
                      }}
                      autoComplete="current-password"
                      placeholder="Masukkan kata sandi saat ini"
                    />
                  </label>

                  <label className="acc-field">
                    <span>Kata sandi baru</span>
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        setPasswordStatus({ type: '', text: '' });
                      }}
                      minLength={6}
                      autoComplete="new-password"
                      placeholder="Minimal 6 karakter"
                    />
                  </label>

                  <label className="acc-field">
                    <span>Ulangi kata sandi baru</span>
                    <input
                      type="password"
                      value={confirmNewPassword}
                      onChange={(e) => {
                        setConfirmNewPassword(e.target.value);
                        setPasswordStatus({ type: '', text: '' });
                      }}
                      minLength={6}
                      autoComplete="new-password"
                      placeholder="Ketik ulang kata sandi baru"
                    />
                  </label>

                  {passwordStatus.text && (
                    <p className={`acc-status ${passwordStatus.type}`} role="status">
                      {passwordStatus.text}
                    </p>
                  )}

                  <div className="acc-form-foot">
                    <button type="submit" className="acc-btn-primary" disabled={isSavingPassword}>
                      {isSavingPassword ? 'Memproses...' : 'Perbarui sandi'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {accountSection === 'bookmarks' && (
              <div>
                <div className="acc-body-head">
                  <div>
                    <span className="step-kicker">KOLEKSI TERSIMPAN</span>
                    <h2>Bookmark game</h2>
                  </div>
                  <button
                    type="button"
                    className="acc-icon-refresh"
                    onClick={() => fetchBookmarks()}
                    disabled={isLoadingBookmarks}
                    title="Muat ulang daftar bookmark"
                    aria-label="Muat ulang daftar bookmark"
                  >
                    <Icon name="refresh" width="13px" height="13px" />
                  </button>
                </div>

                {bookmarksError && bookmarks.length > 0 && (
                  <p className="acc-status error" role="alert" style={{ marginBottom: 16 }}>
                    {bookmarksError}
                  </p>
                )}

                {bookmarks.length > 0 && (
                  <div className="acc-bookmark-toolbar">
                    <label className="acc-bookmark-search">
                      <Icon name="search" width="13px" height="13px" />
                      <input
                        type="search"
                        value={bookmarkSearch}
                        onChange={(e) => setBookmarkSearch(e.target.value)}
                        placeholder="Cari judul, genre, tag, atau developer..."
                        aria-label="Cari game di bookmark"
                      />
                    </label>
                    <span className="acc-bookmark-total">
                      <strong>{filteredBookmarks.length}</strong> dari {bookmarks.length} game
                    </span>
                  </div>
                )}

                {isLoadingBookmarks && bookmarks.length === 0 ? (
                  <p className="acc-empty">Memuat bookmark...</p>
                ) : bookmarksError && bookmarks.length === 0 ? (
                  <div className="acc-empty-box">
                    <p className="acc-empty error">{bookmarksError}</p>
                    <button
                      type="button"
                      className="acc-inline-link"
                      onClick={() => fetchBookmarks()}
                    >
                      Coba lagi
                    </button>
                  </div>
                ) : bookmarks.length === 0 ? (
                  <div className="acc-empty-box">
                    <p className="acc-empty">
                      Belum ada game yang di-bookmark. Simpan referensi game dari halaman detail game untuk melihatnya di sini.
                    </p>
                    <div className="flex items-center gap-4 flex-wrap">
                      <button
                        type="button"
                        className="acc-inline-link"
                        onClick={() => navigateTo('library')}
                      >
                        Jelajahi game <Icon name="arrow-right" width="12px" height="12px" />
                      </button>
                      <button
                        type="button"
                        className="acc-inline-link"
                        onClick={() => navigateTo('search')}
                      >
                        Cari game serupa <Icon name="arrow-right" width="12px" height="12px" />
                      </button>
                    </div>
                  </div>
                ) : filteredBookmarks.length === 0 ? (
                  <div className="acc-empty-box">
                    <p className="acc-empty">Tidak ada bookmark yang cocok dengan pencarian Anda.</p>
                    <button
                      type="button"
                      className="acc-inline-link"
                      onClick={() => setBookmarkSearch('')}
                    >
                      Reset pencarian
                    </button>
                  </div>
                ) : (
                  <div className="acc-bookmark-list" id="account-bookmarks-list">
                    {filteredBookmarks.map((bm) => {
                      const game = bm?.game || {};
                      const title = game.title || game.name || 'Untitled Game';
                      const genres = Array.isArray(game.genres)
                        ? game.genres
                        : game.genreLabel
                        ? [game.genreLabel]
                        : game.genre
                        ? [game.genre]
                        : [];
                      const appId = game.appId ?? game.app_id ?? bm.app_id;
                      const isRealSteamGame =
                        game.source === 'recommender' ||
                        game.source === 'catalog' ||
                        Boolean(game.appId || game.app_id);
                      const steamUrl =
                        isRealSteamGame && appId
                          ? `https://store.steampowered.com/app/${appId}`
                          : `https://store.steampowered.com/search/?term=${encodeURIComponent(title)}`;
                      const isRemoving = isBookmarkPending(game) || isBookmarkPending({ id: bm.app_id });
                      const priceLabel = formatPrice(game.price);

                      return (
                        <article key={bm.id ?? bm.app_id} className="acc-bookmark-card">
                          <BookmarkThumb game={game} title={title} />

                          <div className="acc-bookmark-body">
                            <div className="acc-bookmark-head">
                              <div className="min-w-0">
                                <div className="acc-chip-row" style={{ marginBottom: 6 }}>
                                  {genres.slice(0, 2).map((g) => (
                                    <span key={g} className="acc-mini-chip genre">
                                      {g}
                                    </span>
                                  ))}
                                  {priceLabel !== '-' && (
                                    <span className="acc-mini-chip">{priceLabel}</span>
                                  )}
                                </div>
                                <h3 className="acc-bookmark-title">{title}</h3>
                              </div>

                              <span className="acc-item-date">
                                Disimpan {formatShortDate(bm.created_at)}
                              </span>
                            </div>

                            <div className="acc-item-meta">
                              <span>{game.developer || 'Steam Developer'}</span>
                              {game.owners && (
                                <>
                                  <span>&middot;</span>
                                  <span>{game.owners} pemilik</span>
                                </>
                              )}
                              {game.year && game.year !== '-' && (
                                <>
                                  <span>&middot;</span>
                                  <span>{game.year}</span>
                                </>
                              )}
                            </div>

                            <p className="acc-item-desc">
                              {game.description || 'Deskripsi belum tersedia.'}
                            </p>

                            <div className="acc-bookmark-actions">
                              <a
                                href={steamUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rekdev-steam-link"
                                title="Buka di Steam Store"
                              >
                                <span>Steam</span>
                                <Icon name="external-link" width="11px" height="11px" />
                              </a>

                              <button
                                type="button"
                                className="acc-bookmark-remove-btn"
                                onClick={() => removeBookmark(bm)}
                                disabled={isRemoving}
                                title="Hapus dari bookmark"
                              >
                                <Icon name="trash" width="12px" height="12px" />
                                <span>{isRemoving ? 'Menghapus...' : 'Hapus'}</span>
                              </button>

                              <button
                                type="button"
                                className="rekdev-detail-btn"
                                onClick={() => handleOpenBookmarkedGame(bm)}
                              >
                                <span>Lihat Detail</span>
                                <Icon name="arrow-right" width="12px" height="12px" />
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {accountSection === 'history' && (
              <div>
                <div className="acc-body-head">
                  <div>
                    <span className="step-kicker">AKTIVITAS</span>
                    <h2>Riwayat riset ide</h2>
                  </div>
                  <button
                    type="button"
                    className="acc-icon-refresh"
                    onClick={loadUserHistory}
                    disabled={isLoadingHistory}
                    title="Muat ulang riwayat riset"
                    aria-label="Muat ulang riwayat riset"
                  >
                    <Icon name="refresh" width="13px" height="13px" />
                  </button>
                </div>

                {isLoadingHistory && combinedHistory.length === 0 ? (
                  <p className="acc-empty">Memuat riwayat...</p>
                ) : combinedHistory.length === 0 ? (
                  <div className="acc-empty-box">
                    <p className="acc-empty">Belum ada riwayat riset ide untuk akun ini.</p>
                    <button
                      type="button"
                      className="acc-inline-link"
                      onClick={() => navigateTo('search')}
                    >
                      Cari game serupa <Icon name="arrow-right" width="12px" height="12px" />
                    </button>
                  </div>
                ) : (
                  <div className="acc-list">
                    {combinedHistory.map((item) => (
                      <div key={item.id} className="acc-list-item">
                        <div className="acc-item-top">
                          <div className="acc-chip-row">
                            {item.genres.slice(0, 2).map((g) => (
                              <span key={g} className="acc-mini-chip genre">
                                {g}
                              </span>
                            ))}
                            {item.tags.slice(0, 2).map((t) => (
                              <span key={t} className="acc-mini-chip">
                                {t}
                              </span>
                            ))}
                          </div>
                          <span className="acc-item-date">{formatShortDate(item.date)}</span>
                        </div>

                        <p className="acc-item-desc">{item.description}</p>

                        <div className="acc-item-foot">
                          <button
                            type="button"
                            className="acc-inline-link"
                            onClick={() => handleLoadHistoryToForm(item)}
                          >
                            Muat ke form <Icon name="arrow-right" width="11px" height="11px" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {accountSection === 'feedback' && (
              <div>
                <div className="acc-body-head">
                  <div>
                    <span className="step-kicker">MASUKAN</span>
                    <h2>Status masukan terkirim</h2>
                  </div>
                  <button
                    type="button"
                    className="acc-icon-refresh"
                    onClick={loadUserFeedbacks}
                    disabled={isLoadingFeedback}
                    title="Muat ulang status masukan"
                    aria-label="Muat ulang status masukan"
                  >
                    <Icon name="refresh" width="13px" height="13px" />
                  </button>
                </div>

                {isLoadingFeedback ? (
                  <p className="acc-empty">Memuat masukan...</p>
                ) : feedbackError ? (
                  <div className="acc-empty-box">
                    <p className="acc-empty error">{feedbackError}</p>
                    <button type="button" className="acc-inline-link" onClick={loadUserFeedbacks}>
                      Coba lagi
                    </button>
                  </div>
                ) : userFeedbacks.length === 0 ? (
                  <p className="acc-empty">Belum ada masukan yang dikirim dari email ini.</p>
                ) : (
                  <div className="acc-list">
                    {userFeedbacks.map((fb) => {
                      const isResolved = fb.status === 'resolved';
                      return (
                        <div key={fb.id} className="acc-list-item">
                          <div className="acc-item-top">
                            <strong className="acc-item-title">{fb.title}</strong>
                            <span className={`acc-fb-status ${isResolved ? 'resolved' : ''}`}>
                              {isResolved ? 'Selesai' : 'Menunggu'}
                            </span>
                          </div>

                          <div className="acc-item-meta">
                            <span>{FEEDBACK_TYPE_LABELS[fb.type] || 'Masukan'}</span>
                            <span>&middot;</span>
                            <span>{formatShortDate(fb.created_at)}</span>
                          </div>

                          <p className="acc-item-desc">{fb.message}</p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="account-view" id="login-view" aria-labelledby="login-title">
      <div className="auth-console">
        <aside className="auth-aside">
          <span className="brand-mark" aria-hidden="true">
            <span></span>
            <span></span>
            <span></span>
          </span>

          <span className="step-kicker">AKUN REKDEV</span>
          <h2>Masuk ke ruang kerja</h2>

          <ul className="auth-scope-list">
            <li>
              <Icon name="search" width="14px" height="14px" />
              <span>Pencarian kemiripan game Steam</span>
            </li>
            <li>
              <Icon name="chart" width="14px" height="14px" />
              <span>Statistik genre &amp; estimasi pasar</span>
            </li>
            <li>
              <Icon name="bookmark" width="14px" height="14px" />
              <span>Simpan &amp; kelola bookmark game</span>
            </li>
            <li>
              <Icon name="history" width="14px" height="14px" />
              <span>Riwayat riset ide &amp; status masukan</span>
            </li>
          </ul>
        </aside>

        <div className="auth-main">
          {activePanel !== 'recovery' && (
            <div className="auth-tabs" role="tablist" aria-label="Mode autentikasi">
              <button
                type="button"
                role="tab"
                id="show-login"
                aria-selected={activePanel === 'login'}
                className={`auth-tab ${activePanel === 'login' ? 'active' : ''}`}
                onClick={() => {
                  setActivePanel('login');
                  setLoginFeedback('');
                }}
              >
                Masuk
              </button>
              <button
                type="button"
                role="tab"
                id="show-signup"
                aria-selected={activePanel === 'signup'}
                className={`auth-tab ${activePanel === 'signup' ? 'active' : ''}`}
                onClick={() => {
                  setActivePanel('signup');
                  setSignupFeedback('');
                }}
              >
                Daftar akun
              </button>
            </div>
          )}

          {routeGuardFeedback && (
            <div className="auth-guard-alert" id="route-guard-feedback" role="alert">
              <Icon name="lock" width="15px" height="15px" />
              <span>{routeGuardFeedback}</span>
            </div>
          )}

          {activePanel === 'login' && (
            <div id="login-panel">
              <h2 id="login-title" className="auth-heading">
                Masuk
              </h2>

              <form id="login-form" className="login-form" onSubmit={handleLoginSubmit} noValidate>
                <label className="login-field">
                  <span>Email</span>
                  <input
                    type="email"
                    name="email"
                    required
                    autoComplete="username"
                    placeholder="nama@email.com"
                    value={loginEmail}
                    onChange={(e) => {
                      setLoginEmail(e.target.value);
                      setLoginFeedback('');
                    }}
                  />
                </label>

                <label className="login-field">
                  <span>Kata sandi</span>
                  <input
                    type="password"
                    name="password"
                    required
                    minLength={6}
                    autoComplete="current-password"
                    placeholder="Masukkan kata sandi"
                    value={loginPassword}
                    onChange={(e) => {
                      setLoginPassword(e.target.value);
                      setLoginFeedback('');
                    }}
                  />
                </label>

                <div className="login-options">
                  <label>
                    <input type="checkbox" name="remember" /> Ingat saya
                  </label>
                  <button
                    className="text-action"
                    type="button"
                    id="show-recovery"
                    onClick={() => setActivePanel('recovery')}
                  >
                    Lupa kata sandi?
                  </button>
                </div>

                <button className="login-submit" type="submit">
                  <span>Masuk</span>
                  <Icon name="arrow-right" />
                </button>

                {loginFeedback && (
                  <p className="login-feedback" data-state={loginFeedbackState} role="status">
                    {loginFeedback}
                  </p>
                )}
              </form>
            </div>
          )}

          {activePanel === 'signup' && (
            <div id="signup-panel">
              <h2 id="signup-title" className="auth-heading">
                Buat akun baru
              </h2>

              <form id="signup-form" className="login-form" onSubmit={handleSignupSubmit} noValidate>
                <label className="login-field">
                  <span>Nama tampilan</span>
                  <input
                    type="text"
                    name="fullName"
                    required
                    minLength={2}
                    maxLength={80}
                    placeholder="Nama kamu atau studio"
                    value={signupName}
                    onChange={(e) => {
                      setSignupName(e.target.value);
                      setSignupFeedback('');
                    }}
                  />
                </label>

                <label className="login-field">
                  <span>Email</span>
                  <input
                    type="email"
                    name="email"
                    required
                    placeholder="nama@email.com"
                    value={signupEmail}
                    onChange={(e) => {
                      setSignupEmail(e.target.value);
                      setSignupFeedback('');
                    }}
                  />
                </label>

                <div className="acc-field-pair">
                  <label className="login-field">
                    <span>Kata sandi</span>
                    <input
                      type="password"
                      name="password"
                      required
                      minLength={6}
                      placeholder="Minimal 6 kar."
                      value={signupPassword}
                      onChange={(e) => {
                        setSignupPassword(e.target.value);
                        setSignupFeedback('');
                      }}
                    />
                  </label>

                  <label className="login-field">
                    <span>Ulangi sandi</span>
                    <input
                      type="password"
                      name="confirmPassword"
                      required
                      minLength={6}
                      placeholder="Ketik ulang"
                      value={signupConfirmPassword}
                      onChange={(e) => {
                        setSignupConfirmPassword(e.target.value);
                        setSignupFeedback('');
                      }}
                    />
                  </label>
                </div>

                <button className="login-submit" type="submit">
                  <span>Buat akun</span>
                  <Icon name="arrow-right" />
                </button>

                {signupFeedback && (
                  <p className="login-feedback" data-state={signupFeedbackState} role="status">
                    {signupFeedback}
                  </p>
                )}
              </form>
            </div>
          )}

          {activePanel === 'recovery' && (
            <div id="recovery-panel">
              <h2 id="recovery-title" className="auth-heading">
                Pemulihan kata sandi
              </h2>
              <p className="auth-recovery-note">
                Pengiriman tautan reset melalui email belum aktif. Hubungi administrator (
                <strong>admin@rekdev.id</strong>) untuk mengatur ulang kata sandi akun yang terdaftar.
              </p>

              <button
                type="button"
                className="acc-inline-link"
                id="back-to-login"
                onClick={() => {
                  setActivePanel('login');
                  setRouteGuardFeedback('');
                }}
              >
                <Icon name="arrow-left" width="12px" height="12px" /> Kembali ke masuk
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
