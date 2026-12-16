import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { INITIAL_MANAGE_GAMES } from '../constants/data';
import { supabase } from '../lib/supabase';
import { fetchRecommendations } from '../lib/recommender';

const AppContext = createContext();

const mapFromSupabase = (row) => {
  const gList = Array.isArray(row.genres) && row.genres.length > 0 ? row.genres : [row.genre || 'Simulation'];
  const firstGenre = gList[0] || 'Simulation';
  const colors = ['art-green', 'art-blue', 'art-amber', 'art-purple', 'art-sand'];
  const colorIndex = (typeof row.id === 'number' ? row.id : 1) % colors.length;

  return {
    id: row.id,
    appId: row.app_id || row.id?.toString(),
    app_id: row.app_id,
    name: row.name,
    title: row.name,
    genre: firstGenre,
    genres: gList,
    tags: Array.isArray(row.tags) ? row.tags : [],
    description: row.description || '',
    developer: row.developer || 'RekDev Studio',
    releaseDate: row.release_date || '',
    release_date: row.release_date || '',
    releaseYear: row.release_date ? row.release_date.substring(0, 4) : '2024',
    price: Number(row.price) || 0,
    owners: row.owners || (row.owners_estimated ? `${Math.round(row.owners_estimated / 1000)} rb` : '0 rb'),
    ownersNum: Number(row.owners_estimated) || 0,
    ownersEstimated: Number(row.owners_estimated) || 0,
    positiveRating: row.positive_rating || 90,
    score: row.positive_rating || 90,
    source: 'Supabase',
    artColor: colors[colorIndex],
    artInitial: (row.name || 'G').trim().charAt(0).toUpperCase()
  };
};

export function getGameAppId(game) {
  if (!game) return '';
  const raw = game.appId ?? game.app_id ?? game.id;
  if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
    return String(raw).trim();
  }
  const fallback = game.title || game.name;
  return fallback ? String(fallback).trim() : '';
}

const normalizeGameForBookmark = (game, appId) => {
  const title = game.title || game.name || 'Untitled Game';
  const cleaned = {
    ...game,
    id: game.id ?? appId,
    appId: game.appId ?? game.app_id ?? appId,
    title,
    name: game.name || title
  };
  return JSON.parse(JSON.stringify(cleaned));
};

const dedupeBookmarks = (rows) => {
  const seen = new Set();
  const list = [];
  for (const row of rows || []) {
    const key = String(row?.app_id ?? getGameAppId(row?.game) ?? row?.id ?? '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    list.push({
      ...row,
      app_id: key
    });
  }
  return list;
};

export function AppProvider({ children }) {
  // Navigation - default to 'account' for unauthenticated visitors
  const [currentView, setCurrentView] = useState('account');
  const [detailSource, setDetailSource] = useState('results');
  const [selectedGame, setSelectedGame] = useState(null);
  const [accountSection, setAccountSection] = useState('profile');

  useEffect(() => {
    document.documentElement.removeAttribute('data-theme');
    localStorage.removeItem('rekdev_theme');
  }, []);

  // Search State
  const [selectedGenres, setSelectedGenres] = useState([]);
  const [selectedTags, setSelectedTags] = useState([]);
  const [description, setDescription] = useState('');
  const [searchSummary, setSearchSummary] = useState('');

  // Riwayat Riset 
  const [searchHistory, setSearchHistory] = useState(() => {
    try {
      const saved = localStorage.getItem('rekdev_search_history');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const addSearchHistory = (entry) => {
    setSearchHistory((prev) => {
      const updated = [
        {
          id: Date.now().toString(),
          timestamp: new Date().toISOString(),
          ...entry
        },
        ...prev.filter((item) => item.description !== entry.description).slice(0, 7)
      ];
      try {
        localStorage.setItem('rekdev_search_history', JSON.stringify(updated));
      } catch (err) {
        console.warn('Gagal menyimpan riwayat riset lokal:', err);
      }
      return updated;
    });
  };

  const clearSearchHistory = () => {
    setSearchHistory([]);
    try {
      localStorage.removeItem('rekdev_search_history');
    } catch (err) {
      console.warn('Gagal menghapus riwayat riset lokal:', err);
    }
  };

  // Session
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [role, setRole] = useState('developer'); // 'developer' | 'admin'
  const [userEmail, setUserEmail] = useState('');
  const [userName, setUserName] = useState('');
  const [routeGuardFeedback, setRouteGuardFeedback] = useState('');

  // Bookmarks State (tersinkron dengan tabel `bookmarks` di Supabase)
  const [bookmarks, setBookmarks] = useState([]);
  const [isLoadingBookmarks, setIsLoadingBookmarks] = useState(false);
  const [bookmarksError, setBookmarksError] = useState('');
  const [togglingBookmarkIds, setTogglingBookmarkIds] = useState([]);

  // Saved Concepts State untuk Analisis Pasar v3.2 (tersinkron dengan tabel `saved_concepts` di Supabase)
  const [savedConcepts, setSavedConcepts] = useState([]);
  const [isLoadingConcepts, setIsLoadingConcepts] = useState(false);
  const [isSavingConcept, setIsSavingConcept] = useState(false);
  const [conceptsNotice, setConceptsNotice] = useState('');
  const [selectedConceptId, setSelectedConceptId] = useState('');
  const [activeMarketConcept, setActiveMarketConcept] = useState(null);

  // Recommendation State (hasil dari API TF-IDF + Cosine Similarity)
  const [results, setResults] = useState([]);
  const [resultsMeta, setResultsMeta] = useState(null);
  const [isLoadingResults, setIsLoadingResults] = useState(false);
  const [resultsError, setResultsError] = useState('');
  const [activeQuery, setActiveQuery] = useState(null);
  const lastQueryRef = useRef(null);
  const requestIdRef = useRef(0);

  // Manage Data State
  const [games, setGames] = useState(INITIAL_MANAGE_GAMES);
  const [isLoadingGames, setIsLoadingGames] = useState(false);
  const [updateLogs, setUpdateLogs] = useState([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);

  // Fetch games from Supabase
  const fetchGames = async () => {
    try {
      setIsLoadingGames(true);
      const { data, error } = await supabase
        .from('games')
        .select('*')
        .order('id', { ascending: false });

      if (error) {
        console.error('Error fetching games from Supabase:', error);
        return;
      }

      if (data && data.length > 0) {
        setGames(data.map(mapFromSupabase));
      }
    } catch (err) {
      console.error('Unexpected error loading games:', err);
    } finally {
      setIsLoadingGames(false);
    }
  };

  // Fetch update_logs from Supabase
  const fetchLogs = async () => {
    try {
      setIsLoadingLogs(true);
      const { data, error } = await supabase
        .from('update_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30);

      if (error) {
        console.error('Error fetching logs from Supabase:', error);
        return;
      }

      if (data) {
        setUpdateLogs(data);
      }
    } catch (err) {
      console.error('Unexpected error loading logs:', err);
    } finally {
      setIsLoadingLogs(false);
    }
  };

  useEffect(() => {
    fetchGames();
    fetchLogs();
  }, []);

  const fetchBookmarks = async (emailOverride) => {
    const targetEmail = (emailOverride ?? userEmail ?? '').trim().toLowerCase();
    if ((!isLoggedIn && !emailOverride) || !targetEmail) {
      setBookmarks([]);
      setBookmarksError('');
      return [];
    }

    const storageKey = `rekdev_bookmarks_${targetEmail}`;
    setIsLoadingBookmarks(true);
    setBookmarksError('');

    try {
      const { data, error } = await supabase
        .from('bookmarks')
        .select('*')
        .eq('user_email', targetEmail)
        .order('created_at', { ascending: false });

      if (error) throw error;

      const deduped = dedupeBookmarks(data || []);
      setBookmarks(deduped);
      try {
        localStorage.setItem(storageKey, JSON.stringify(deduped));
      } catch {
        /* abaikan batas kuota storage lokal */
      }
      return deduped;
    } catch (err) {
      console.error('Gagal memuat bookmark dari Supabase:', err);
      try {
        const cached = localStorage.getItem(storageKey);
        if (cached) {
          setBookmarks(dedupeBookmarks(JSON.parse(cached)));
        }
      } catch {
        /* abaikan cache rusak */
      }
      setBookmarksError(err?.message || 'Gagal memuat daftar bookmark.');
      return [];
    } finally {
      setIsLoadingBookmarks(false);
    }
  };

  useEffect(() => {
    if (isLoggedIn && userEmail) {
      fetchBookmarks(userEmail);
      fetchConcepts(userEmail);
    } else {
      setBookmarks([]);
      setBookmarksError('');
      setSavedConcepts([]);
      setConceptsNotice('');
      setSelectedConceptId('');
      setActiveMarketConcept(null);
    }
  }, [isLoggedIn, userEmail]);

  const buildConceptTitle = ({ title, genres, tags, description }) => {
    const clean = (title || '').trim();
    if (clean) return clean.slice(0, 80);
    const g = Array.isArray(genres) && genres.length ? genres.slice(0, 2).join(' + ') : '';
    const t = Array.isArray(tags) && tags.length ? tags[0] : '';
    const d = (description || '').trim();
    if (g && t) return `${g} · ${t}`;
    if (g) return g;
    if (d) return d.slice(0, 42) + (d.length > 42 ? '…' : '');
    return 'Konsep Game Baru';
  };

  const fetchConcepts = async (emailOverride) => {
    const targetEmail = (emailOverride ?? userEmail ?? '').trim().toLowerCase();
    if ((!isLoggedIn && !emailOverride) || !targetEmail) {
      setSavedConcepts([]);
      setConceptsNotice('');
      return [];
    }

    const storageKey = `rekdev_concepts_${targetEmail}`;
    setIsLoadingConcepts(true);
    setConceptsNotice('');

    try {
      const { data, error } = await supabase
        .from('saved_concepts')
        .select('*')
        .eq('user_email', targetEmail)
        .order('created_at', { ascending: false });

      if (error) throw error;

      const list = Array.isArray(data) ? data : [];
      setSavedConcepts(list);
      try {
        localStorage.setItem(storageKey, JSON.stringify(list));
      } catch {
        /* abaikan */
      }
      return list;
    } catch (err) {
      console.warn('Gagal memuat konsep dari Supabase:', err);
      const isMissingTable =
        err?.code === 'PGRST205' ||
        err?.code === '42P01' ||
        String(err?.message || '').toLowerCase().includes('saved_concepts');

      try {
        const cached = localStorage.getItem(storageKey);
        if (cached) {
          setSavedConcepts(JSON.parse(cached));
        }
      } catch {
        /* abaikan */
      }
      setConceptsNotice(
        isMissingTable
          ? 'Tabel `saved_concepts` belum dibuat di Supabase — konsep sementara tersimpan lokal di browser sampai skrip SQL dijalankan.'
          : err?.message || 'Gagal memuat konsep tersimpan dari Supabase.'
      );
      return [];
    } finally {
      setIsLoadingConcepts(false);
    }
  };

  const saveConcept = async ({ title = '', genres = [], tags = [], description = '' }) => {
    if (!isLoggedIn || !userEmail) {
      return { success: false, requiresAuth: true };
    }

    const cleanGenres = Array.isArray(genres) ? genres.filter(Boolean) : [];
    const cleanTags = Array.isArray(tags) ? tags.filter(Boolean) : [];
    const cleanDesc = (description || '').trim();
    if (cleanGenres.length === 0 && cleanTags.length === 0 && cleanDesc.length < 3) {
      return { success: false, error: 'Isi minimal satu genre, tag, atau deskripsi ide terlebih dahulu.' };
    }

    const normalizedEmail = userEmail.trim().toLowerCase();
    const storageKey = `rekdev_concepts_${normalizedEmail}`;
    const resolvedTitle = buildConceptTitle({
      title,
      genres: cleanGenres,
      tags: cleanTags,
      description: cleanDesc
    });

    setIsSavingConcept(true);
    setConceptsNotice('');

    try {
      const { data, error } = await supabase
        .from('saved_concepts')
        .insert([
          {
            user_email: normalizedEmail,
            title: resolvedTitle,
            genres: cleanGenres,
            tags: cleanTags,
            description: cleanDesc
          }
        ])
        .select();

      if (error) throw error;

      const inserted =
        Array.isArray(data) && data[0]
          ? data[0]
          : {
              id: `local-${Date.now()}`,
              user_email: normalizedEmail,
              title: resolvedTitle,
              genres: cleanGenres,
              tags: cleanTags,
              description: cleanDesc,
              created_at: new Date().toISOString()
            };

      setSavedConcepts((prev) => {
        const next = [inserted, ...prev];
        try {
          localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          /* abaikan */
        }
        return next;
      });
      setSelectedConceptId(String(inserted.id));
      setActiveMarketConcept({
        id: inserted.id,
        title: inserted.title,
        genres: inserted.genres || [],
        tags: inserted.tags || [],
        description: inserted.description || ''
      });
      return { success: true, concept: inserted, localOnly: false };
    } catch (err) {
      console.warn('Gagal menyimpan konsep ke Supabase:', err);
      const isMissingTable =
        err?.code === 'PGRST205' ||
        err?.code === '42P01' ||
        String(err?.message || '').toLowerCase().includes('saved_concepts');

      if (isMissingTable) {
        const localItem = {
          id: `local-${Date.now()}`,
          user_email: normalizedEmail,
          title: resolvedTitle,
          genres: cleanGenres,
          tags: cleanTags,
          description: cleanDesc,
          created_at: new Date().toISOString(),
          _localOnly: true
        };
        setSavedConcepts((prev) => {
          const next = [localItem, ...prev];
          try {
            localStorage.setItem(storageKey, JSON.stringify(next));
          } catch {
            /* abaikan */
          }
          return next;
        });
        setSelectedConceptId(String(localItem.id));
        setActiveMarketConcept({
          id: localItem.id,
          title: localItem.title,
          genres: localItem.genres,
          tags: localItem.tags,
          description: localItem.description
        });
        setConceptsNotice(
          'Tabel `saved_concepts` belum dibuat di Supabase — konsep disimpan sementara di browser. Jalankan `rekdev-api/supabase_saved_concepts.sql` di Supabase SQL Editor untuk sinkronisasi database.'
        );
        return { success: true, concept: localItem, localOnly: true };
      }

      return { success: false, error: err?.message || 'Gagal menyimpan konsep ke Supabase.' };
    } finally {
      setIsSavingConcept(false);
    }
  };

  const deleteConcept = async (conceptId) => {
    if (!isLoggedIn || !userEmail) {
      return { success: false, requiresAuth: true };
    }

    const idStr = String(conceptId ?? '');
    if (!idStr) return { success: false, error: 'Konsep tidak ditemukan.' };

    const normalizedEmail = userEmail.trim().toLowerCase();
    const storageKey = `rekdev_concepts_${normalizedEmail}`;
    const isLocalOnly = idStr.startsWith('local-');

    try {
      if (!isLocalOnly) {
        const { error } = await supabase
          .from('saved_concepts')
          .delete()
          .eq('user_email', normalizedEmail)
          .eq('id', conceptId);

        if (error) throw error;
      }

      setSavedConcepts((prev) => {
        const next = prev.filter((c) => String(c.id) !== idStr);
        try {
          localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          /* abaikan */
        }
        return next;
      });

      if (String(selectedConceptId) === idStr) {
        setSelectedConceptId('');
      }
      return { success: true };
    } catch (err) {
      console.error('Gagal menghapus konsep:', err);
      return { success: false, error: err?.message || 'Gagal menghapus konsep.' };
    }
  };

  const isBookmarked = (game) => {
    const appId = getGameAppId(game);
    if (!appId) return false;
    return bookmarks.some((b) => String(b.app_id) === appId);
  };

  const isBookmarkPending = (game) => {
    const appId = getGameAppId(game);
    return Boolean(appId && togglingBookmarkIds.includes(appId));
  };

  const toggleBookmark = async (game) => {
    if (!isLoggedIn || !userEmail) {
      return { success: false, requiresAuth: true };
    }

    const appId = getGameAppId(game);
    if (!appId) {
      return { success: false, error: 'ID game tidak valid untuk disimpan ke bookmark.' };
    }

    if (togglingBookmarkIds.includes(appId)) {
      return { success: false, pending: true };
    }

    const normalizedEmail = userEmail.trim().toLowerCase();
    const storageKey = `rekdev_bookmarks_${normalizedEmail}`;
    const alreadySaved = bookmarks.some((b) => String(b.app_id) === appId);

    setTogglingBookmarkIds((prev) => [...prev, appId]);
    setBookmarksError('');

    try {
      if (alreadySaved) {
        const { error } = await supabase
          .from('bookmarks')
          .delete()
          .eq('user_email', normalizedEmail)
          .eq('app_id', appId);

        if (error) throw error;

        setBookmarks((prev) => {
          const next = prev.filter((b) => String(b.app_id) !== appId);
          try {
            localStorage.setItem(storageKey, JSON.stringify(next));
          } catch {
            /* abaikan */
          }
          return next;
        });

        return { success: true, bookmarked: false };
      }

      const gameSnapshot = normalizeGameForBookmark(game, appId);
      const { data, error } = await supabase
        .from('bookmarks')
        .insert([
          {
            user_email: normalizedEmail,
            app_id: appId,
            game: gameSnapshot
          }
        ])
        .select();

      if (error) {
        if (error.code === '23505') {
          await fetchBookmarks(normalizedEmail);
          return { success: true, bookmarked: true };
        }
        throw error;
      }

      const inserted =
        Array.isArray(data) && data[0]
          ? data[0]
          : {
              id: Date.now(),
              user_email: normalizedEmail,
              app_id: appId,
              game: gameSnapshot,
              created_at: new Date().toISOString()
            };

      setBookmarks((prev) => {
        const next = dedupeBookmarks([inserted, ...prev]);
        try {
          localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          /* abaikan */
        }
        return next;
      });

      return { success: true, bookmarked: true };
    } catch (err) {
      console.error('Gagal memperbarui bookmark:', err);
      return {
        success: false,
        error: err?.message || 'Gagal memperbarui bookmark di database.'
      };
    } finally {
      setTogglingBookmarkIds((prev) => prev.filter((id) => id !== appId));
    }
  };

  const removeBookmark = async (bookmarkOrAppId) => {
    if (!isLoggedIn || !userEmail) {
      return { success: false, requiresAuth: true };
    }

    const appId =
      typeof bookmarkOrAppId === 'object'
        ? String(bookmarkOrAppId?.app_id ?? getGameAppId(bookmarkOrAppId?.game) ?? '')
        : String(bookmarkOrAppId || '');
    const rowId = typeof bookmarkOrAppId === 'object' ? bookmarkOrAppId?.id : null;
    const key = appId || String(rowId || '');
    if (!key) {
      return { success: false, error: 'Bookmark tidak ditemukan.' };
    }

    if (togglingBookmarkIds.includes(key)) {
      return { success: false, pending: true };
    }

    const normalizedEmail = userEmail.trim().toLowerCase();
    const storageKey = `rekdev_bookmarks_${normalizedEmail}`;
    setTogglingBookmarkIds((prev) => [...prev, key]);
    setBookmarksError('');

    try {
      let query = supabase.from('bookmarks').delete().eq('user_email', normalizedEmail);
      query = appId ? query.eq('app_id', appId) : query.eq('id', rowId);

      const { error } = await query;
      if (error) throw error;

      setBookmarks((prev) => {
        const next = prev.filter((b) =>
          appId ? String(b.app_id) !== appId : b.id !== rowId
        );
        try {
          localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          /* abaikan */
        }
        return next;
      });

      return { success: true };
    } catch (err) {
      console.error('Gagal menghapus bookmark:', err);
      setBookmarksError(err?.message || 'Gagal menghapus bookmark.');
      return { success: false, error: err?.message || 'Gagal menghapus bookmark.' };
    } finally {
      setTogglingBookmarkIds((prev) => prev.filter((id) => id !== key));
    }
  };

  // Minta rekomendasi ke API. Dipanggil dari halaman Cari Game.
  const runRecommendation = async (query) => {
    lastQueryRef.current = query;
    setActiveQuery(query);
    const requestId = ++requestIdRef.current; // jawaban lama diabaikan bila ada pencarian baru
    setIsLoadingResults(true);
    setResultsError('');
    setResults([]);
    setResultsMeta(null);
    try {
      const data = await fetchRecommendations(query);
      if (requestId !== requestIdRef.current) return;
      // Field "score" dipakai tampilan lama untuk kemiripan (persen).
      setResults((data.results || []).map((g) => ({ ...g, score: g.similarity, source: 'recommender' })));
      setResultsMeta(data.meta || null);
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      console.error('Gagal mengambil rekomendasi:', err);
      setResultsError(err.message || 'Gagal mengambil rekomendasi.');
    } finally {
      if (requestId === requestIdRef.current) setIsLoadingResults(false);
    }
  };

  const retryRecommendation = () => {
    if (lastQueryRef.current) runRecommendation(lastQueryRef.current);
  };

  const navigateTo = (view, options = {}) => {
    // Route guard: Cari game, Hasil, dan Analisis pasar wajib login
    if ((view === 'search' || view === 'results' || view === 'dashboard') && !isLoggedIn) {
      setCurrentView('account');
      const featureName = view === 'dashboard' ? 'Analisis Pasar' : 'Cari Game';
      setRouteGuardFeedback(
        `Fitur ${featureName} dikunci. Silakan masuk terlebih dahulu dengan email Developer atau Admin.`
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    // Route guard: Kelola data wajib admin
    if (view === 'manage' && (!isLoggedIn || role !== 'admin')) {
      setCurrentView('account');
      setRouteGuardFeedback(
        isLoggedIn
          ? 'Halaman Kelola data hanya dapat diakses dengan akun berlisensi Admin (admin@rekdev.id).'
          : 'Silakan masuk dengan akun Admin (admin@rekdev.id) untuk membuka halaman Kelola data.'
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setRouteGuardFeedback('');
    if (options.game) {
      setSelectedGame(options.game);
    }
    if (options.source) {
      setDetailSource(options.source);
    }
    if (options.accountSection) {
      setAccountSection(options.accountSection);
    }
    setCurrentView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const login = (roleOrUser = 'developer', redirectTo = null) => {
    setIsLoggedIn(true);
    if (typeof roleOrUser === 'object') {
      const assignedRole = roleOrUser.role || 'developer';
      setRole(assignedRole);
      setUserEmail(roleOrUser.email || (assignedRole === 'admin' ? 'admin@rekdev.id' : 'developer@rekdev.id'));
      setUserName(roleOrUser.name || (assignedRole === 'admin' ? 'Administrator' : 'Developer'));
    } else {
      setRole(roleOrUser);
      setUserEmail(roleOrUser === 'admin' ? 'admin@rekdev.id' : 'developer@rekdev.id');
      setUserName(roleOrUser === 'admin' ? 'Administrator' : 'Developer');
    }
    setRouteGuardFeedback('');
    if (redirectTo) {
      setCurrentView(redirectTo);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const logout = () => {
    setIsLoggedIn(false);
    setRole('developer');
    setUserEmail('');
    setUserName('');
    setBookmarks([]);
    setBookmarksError('');
    setSavedConcepts([]);
    setConceptsNotice('');
    setSelectedConceptId('');
    setActiveMarketConcept(null);
    setAccountSection('profile');
    setCurrentView('account');
    setRouteGuardFeedback('Sesi Anda telah berakhir. Silakan masuk untuk mengakses Cari Game dan Analisis Pasar.');
  };

  const updateUserName = (nextName) => {
    const cleaned = (nextName || '').trim();
    if (cleaned) setUserName(cleaned);
  };

  const addGame = async (newGame) => {
    try {
      const genreArray = Array.isArray(newGame.genres) && newGame.genres.length > 0
        ? newGame.genres
        : [newGame.genre || 'Action'];

      const dbPayload = {
        name: newGame.name,
        app_id: newGame.appId || Math.floor(1000000 + Math.random() * 9000000).toString(),
        genres: genreArray,
        tags: newGame.tags || ['Singleplayer'],
        description: newGame.description || '',
        developer: newGame.developer || 'RekDev Studio',
        release_date: newGame.releaseDate || newGame.release_date || new Date().toISOString().split('T')[0],
        price: Number(newGame.price) || 0,
        owners: newGame.owners || '0–10 rb',
        owners_estimated: Number(newGame.ownersEstimated) || 0,
        positive_rating: Number(newGame.positiveRating) || 90
      };

      const { data, error } = await supabase
        .from('games')
        .insert([dbPayload])
        .select();

      if (error) {
        console.error('Gagal menyimpan game ke Supabase:', error);
        throw error;
      }

      // Catat ke update_logs
      await supabase.from('update_logs').insert([{
        admin_id: userEmail || 'admin@rekdev.id',
        action: 'INSERT_GAME',
        affected_count: 1,
        notes: `Menambahkan game baru: ${newGame.name}`
      }]);

      await fetchGames();
      await fetchLogs();
      return { success: true, data };
    } catch (err) {
      console.error('Error addGame:', err);
      // Fallback lokal jika ada gangguan
      setGames(prev => [newGame, ...prev]);
      return { success: false, error: err };
    }
  };

  const updateGame = async (updatedGame) => {
    try {
      const genreArray = Array.isArray(updatedGame.genres) && updatedGame.genres.length > 0
        ? updatedGame.genres
        : [updatedGame.genre || 'Action'];

      const dbPayload = {
        name: updatedGame.name,
        genres: genreArray,
        description: updatedGame.description || '',
        developer: updatedGame.developer || 'RekDev Studio',
        release_date: updatedGame.releaseDate || updatedGame.release_date || undefined,
        price: Number(updatedGame.price) || 0,
        owners: updatedGame.owners || '0–10 rb',
        owners_estimated: Number(updatedGame.ownersEstimated) || 0
      };

      const { data, error } = await supabase
        .from('games')
        .update(dbPayload)
        .eq('id', updatedGame.id)
        .select();

      if (error) {
        console.error('Gagal update game di Supabase:', error);
        throw error;
      }

      // Catat ke update_logs
      await supabase.from('update_logs').insert([{
        admin_id: userEmail || 'admin@rekdev.id',
        action: 'UPDATE_GAME',
        affected_count: 1,
        notes: `Memperbarui data game: ${updatedGame.name}`
      }]);

      await fetchGames();
      await fetchLogs();
      return { success: true, data };
    } catch (err) {
      console.error('Error updateGame:', err);
      setGames(prev => prev.map(g => g.id === updatedGame.id ? updatedGame : g));
      return { success: false, error: err };
    }
  };

  const deleteGame = async (id, gameName = '') => {
    try {
      const { error } = await supabase
        .from('games')
        .delete()
        .eq('id', id);

      if (error) {
        console.error('Gagal menghapus game dari Supabase:', error);
        throw error;
      }

      // Catat ke update_logs
      await supabase.from('update_logs').insert([{
        admin_id: userEmail || 'admin@rekdev.id',
        action: 'DELETE_GAME',
        affected_count: 1,
        notes: `Menghapus game ${gameName ? `"${gameName}" ` : ''}(ID: ${id})`
      }]);

      await fetchGames();
      await fetchLogs();
      return { success: true };
    } catch (err) {
      console.error('Error deleteGame:', err);
      setGames(prev => prev.filter(g => g.id !== id));
      return { success: false, error: err };
    }
  };

  return (
    <AppContext.Provider
      value={{
        currentView,
        navigateTo,
        detailSource,
        selectedGame,
        setSelectedGame,
        accountSection,
        setAccountSection,
        selectedGenres,
        setSelectedGenres,
        selectedTags,
        setSelectedTags,
        description,
        setDescription,
        searchSummary,
        setSearchSummary,
        searchHistory,
        addSearchHistory,
        clearSearchHistory,
        results,
        resultsMeta,
        activeQuery,
        isLoadingResults,
        resultsError,
        runRecommendation,
        retryRecommendation,
        isLoggedIn,
        role,
        setRole,
        userEmail,
        userName,
        updateUserName,
        login,
        logout,
        routeGuardFeedback,
        setRouteGuardFeedback,
        games,
        isLoadingGames,
        updateLogs,
        isLoadingLogs,
        fetchGames,
        fetchLogs,
        addGame,
        updateGame,
        deleteGame,
        bookmarks,
        isLoadingBookmarks,
        bookmarksError,
        fetchBookmarks,
        isBookmarked,
        isBookmarkPending,
        toggleBookmark,
        removeBookmark,
        savedConcepts,
        isLoadingConcepts,
        isSavingConcept,
        conceptsNotice,
        selectedConceptId,
        setSelectedConceptId,
        activeMarketConcept,
        setActiveMarketConcept,
        fetchConcepts,
        saveConcept,
        deleteConcept
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
}
