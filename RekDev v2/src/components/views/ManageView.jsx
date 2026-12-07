import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useApp } from '../../context/AppContext';
import { HISTORY_ACTIVITIES } from '../../constants/data';
import { fetchCatalog, fetchStats } from '../../lib/catalog';
import { Icon } from '../Icons';
import { supabase } from '../../lib/supabase';

const PAGE_SIZE = 20;
const ART_COLORS = ['art-green', 'art-blue', 'art-amber', 'art-purple', 'art-sand'];

export function ManageView() {
  const { updateLogs } = useApp();

  // Data katalog & statistik dari rekdev-api (mengikuti logika src)
  const [catalogSearchInput, setCatalogSearchInput] = useState('');
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogData, setCatalogData] = useState({ items: [], total: 0, page: 1, pages: 1 });
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [stats, setStats] = useState(null);

  // CSV Upload State
  const [isDragging, setIsDragging] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState('Belum ada file yang dipilih.');
  const [uploadState, setUploadState] = useState('');

  // History Filter
  const [historyPeriod, setHistoryPeriod] = useState('30');

  // State Feedback & Masukan Pengguna (langsung dari Supabase)
  const [feedbackList, setFeedbackList] = useState([]);
  const [isLoadingFeedback, setIsLoadingFeedback] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');
  const [feedbackTypeFilter, setFeedbackTypeFilter] = useState('all');
  const [feedbackStatusFilter, setFeedbackStatusFilter] = useState('all');
  const [feedbackSearch, setFeedbackSearch] = useState('');

  // Ambil statistik dataset dari rekdev-api (/stats)
  useEffect(() => {
    const controller = new AbortController();
    fetchStats(controller.signal)
      .then(setStats)
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setStats(null);
        }
      });
    return () => controller.abort();
  }, [reloadKey]);

  // Debounce pencarian katalog
  useEffect(() => {
    const timer = setTimeout(() => {
      setCatalogQuery(catalogSearchInput.trim());
      setCatalogPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [catalogSearchInput]);

  // Ambil daftar data game dari rekdev-api (/games)
  useEffect(() => {
    const controller = new AbortController();
    setIsLoadingCatalog(true);
    setCatalogError('');
    fetchCatalog(
      { q: catalogQuery, sort: 'popular', page: catalogPage, page_size: PAGE_SIZE },
      controller.signal
    )
      .then((res) => {
        setCatalogData(res);
        setIsLoadingCatalog(false);
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setCatalogError(err.message || 'Gagal memuat dataset dari rekdev-api.');
        setIsLoadingCatalog(false);
      });
    return () => controller.abort();
  }, [catalogQuery, catalogPage, reloadKey]);

  const fetchFeedbacks = useCallback(async () => {
    setIsLoadingFeedback(true);
    setFeedbackError('');

    try {
      const { data: dbData, error } = await supabase
        .from('feedback')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) {
        throw error;
      }

      setFeedbackList(dbData || []);
    } catch (dbErr) {
      console.error('Gagal memuat feedback dari Supabase:', dbErr);
      setFeedbackList([]);
      setFeedbackError(
        dbErr?.message
          ? `Gagal memuat masukan dari Supabase: ${dbErr.message}`
          : 'Gagal memuat masukan dari Supabase. Pastikan tabel feedback sudah dibuat.'
      );
    } finally {
      setIsLoadingFeedback(false);
    }
  }, []);

  useEffect(() => {
    fetchFeedbacks();
  }, [fetchFeedbacks]);

  const handleToggleResolve = async (id, currentStatus) => {
    const nextStatus = currentStatus === 'resolved' ? 'unread' : 'resolved';
    try {
      const { error } = await supabase.from('feedback').update({ status: nextStatus }).eq('id', id);
      if (error) throw error;

      setFeedbackList((prev) =>
        prev.map((item) => (item.id === id ? { ...item, status: nextStatus } : item))
      );
    } catch (dbErr) {
      console.error('Gagal memperbarui status feedback di Supabase:', dbErr);
      setFeedbackError(
        dbErr?.message
          ? `Gagal memperbarui status di Supabase: ${dbErr.message}`
          : 'Gagal memperbarui status masukan di Supabase.'
      );
    }
  };

  const handleDeleteFeedback = async (id) => {
    const confirmDelete = window.confirm('Apakah Anda yakin ingin menghapus masukan ini?');
    if (!confirmDelete) return;

    try {
      const { error } = await supabase.from('feedback').delete().eq('id', id);
      if (error) throw error;

      setFeedbackList((prev) => prev.filter((item) => item.id !== id));
    } catch (dbErr) {
      console.error('Gagal menghapus feedback di Supabase:', dbErr);
      setFeedbackError(
        dbErr?.message
          ? `Gagal menghapus masukan di Supabase: ${dbErr.message}`
          : 'Gagal menghapus masukan di Supabase.'
      );
    }
  };

  const filteredFeedbacks = useMemo(() => {
    return feedbackList.filter((item) => {
      if (feedbackTypeFilter !== 'all' && item.type !== feedbackTypeFilter) return false;
      if (feedbackStatusFilter === 'unread' && item.status === 'resolved') return false;
      if (feedbackStatusFilter === 'resolved' && item.status !== 'resolved') return false;
      if (feedbackSearch.trim()) {
        const query = feedbackSearch.toLowerCase();
        const matchTitle = item.title?.toLowerCase().includes(query);
        const matchMessage = item.message?.toLowerCase().includes(query);
        const matchEmail = item.user_email?.toLowerCase().includes(query);
        const matchName = item.user_name?.toLowerCase().includes(query);
        if (!matchTitle && !matchMessage && !matchEmail && !matchName) return false;
      }
      return true;
    });
  }, [feedbackList, feedbackTypeFilter, feedbackStatusFilter, feedbackSearch]);

  const formatFeedbackDate = (isoString) => {
    if (!isoString) return 'Baru saja';
    try {
      const d = new Date(isoString);
      return d.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return 'Baru saja';
    }
  };

  const filteredHistory = useMemo(() => {
    if (updateLogs && updateLogs.length > 0) {
      return updateLogs.map((log) => ({
        id: log.id,
        title: log.notes || log.action,
        type:
          log.action &&
          (log.action.includes('INSERT') || log.action.includes('IMPORT') || log.action.includes('SEED'))
            ? 'import'
            : 'edit',
        meta: `${log.admin_id || 'admin@rekdev.id'} · ${log.action}`,
        date: log.created_at ? log.created_at.split('T')[0] : '',
        dateFormatted: log.created_at
          ? new Date(log.created_at).toLocaleDateString('id-ID', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit'
            })
          : 'Baru saja'
      }));
    }

    if (historyPeriod === 'all') return HISTORY_ACTIVITIES;
    const days = Number(historyPeriod);
    const now = new Date('2026-10-16T00:00:00');
    const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);

    return HISTORY_ACTIVITIES.filter((row) => {
      const rowDate = new Date(`${row.date}T00:00:00`);
      return rowDate >= cutoff && rowDate <= now;
    });
  }, [updateLogs, historyPeriod]);

  const handleFile = (file) => {
    if (!file) return;
    const isCsv =
      file.name.toLowerCase().endsWith('.csv') &&
      (!file.type || file.type === 'text/csv' || file.type === 'application/vnd.ms-excel');

    if (!isCsv) {
      setUploadFeedback('Pilih berkas berformat CSV.');
      setUploadState('error');
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setUploadFeedback('Ukuran berkas melebihi batas 10 MB.');
      setUploadState('error');
      return;
    }

    const sizeLabel =
      file.size < 1024 * 1024
        ? `${Math.max(1, Math.round(file.size / 1024))} KB`
        : `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(file.size / (1024 * 1024))} MB`;

    setUploadFeedback(`${file.name} · ${sizeLabel} · dipilih untuk pratinjau; belum diunggah ke database.`);
    setUploadState('ready');
  };

  const totalDatasetGames = stats?.total_games ?? catalogData.total ?? 0;
  const formattedTotal = new Intl.NumberFormat('id-ID').format(totalDatasetGames);
  const formattedTableTotal = new Intl.NumberFormat('id-ID').format(catalogData.total || 0);
  const apiConnected = !catalogError && (stats !== null || catalogData.total > 0);

  return (
    <section className="manage-view" id="manage-data-view" aria-labelledby="manage-title">
      <div className="manage-heading">
        <div>
          <span className="step-kicker">
            ADMINISTRASI{' '}
            <span
              className="demo-pill"
              style={{ background: '#25351e', color: '#c7f36b', border: '1px solid #3d592a' }}
            >
              REKDEV API
            </span>
          </span>
          <h2 id="manage-title">Kelola data game</h2>
          <p>Pantau katalog yang menjadi sumber rekomendasi, analisis pasar, serta masukan dari pengguna.</p>
        </div>
        <div className="manage-heading-actions">
          <span className="manage-status" style={{ color: apiConnected ? '#c7f36b' : '#ff9da7' }}>
            <i style={{ background: apiConnected ? '#c7f36b' : '#ff9da7' }}></i>
            {apiConnected ? 'Server rekdev-api Terhubung' : 'Server rekdev-api Belum Terhubung'}
          </span>
        </div>
      </div>

      <div className="manage-stats">
        <article>
          <span>Total game</span>
          <strong>{formattedTotal}</strong>
          <small>dimuat oleh rekdev-api</small>
        </article>
        <article>
          <span>Data tampil</span>
          <strong>
            {catalogData.items.length} <small>/ {formattedTableTotal}</small>
          </strong>
          <small>halaman {catalogData.page} dari {new Intl.NumberFormat('id-ID').format(catalogData.pages || 1)}</small>
        </article>
        <article>
          <span>Masukan Pengguna</span>
          <strong>{feedbackList.length}</strong>
          <small>
            {feedbackList.filter((f) => f.type === 'issue' && f.status !== 'resolved').length} isu belum selesai
          </small>
        </article>
        <article>
          <span>Sumber data</span>
          <strong>API</strong>
          <small>Dataset Steam via FastAPI</small>
        </article>
      </div>

      <section className="quality-panel" aria-labelledby="quality-title">
        <div className="quality-heading">
          <div>
            <span className="panel-eyebrow">PEMERIKSAAN DATA</span>
            <h3 id="quality-title">Kualitas katalog</h3>
          </div>
          <span className="quality-status">
            <i></i> {apiConnected ? 'Dataset siap' : 'Menunggu API'}
          </span>
        </div>
        <p className="quality-summary">
          <strong>{formattedTotal}</strong> entri dataset dimuat dari <code>rekdev-api</code> untuk mesin rekomendasi, jelajah game, dan analisis pasar.
        </p>
        <div className="quality-checks">
          <div className="quality-check">
            <span className="quality-check-icon pass">
              <Icon name="check" />
            </span>
            <span>
              <strong>Nama dan teks TF-IDF</strong>
              <small>Baris tanpa nama atau soup kosong otomatis disaring</small>
            </span>
            <b>{formattedTotal}</b>
          </div>

          <div className="quality-check">
            <span className="quality-check-icon pass">
              <Icon name="check" />
            </span>
            <span>
              <strong>Skor kualitas &amp; popularitas</strong>
              <small>Wilson score dan log owners dihitung otomatis</small>
            </span>
            <b>Aktif</b>
          </div>

          <div className="quality-check">
            <span className="quality-check-icon pass">
              <Icon name="check" />
            </span>
            <span>
              <strong>Genre terindeks</strong>
              <small>Tersedia untuk filter katalog dan dashboard pasar</small>
            </span>
            <b>{stats?.genres?.length ?? 0}</b>
          </div>

          <div className="quality-check">
            <span className="quality-check-icon pass">
              <Icon name="check" />
            </span>
            <span>
              <strong>Sinkronisasi API</strong>
              <small>Halaman Kelola Data membaca endpoint /games</small>
            </span>
            <b>{apiConnected ? 'Online' : 'Offline'}</b>
          </div>
        </div>
      </section>

      <section className="manage-table-panel" aria-labelledby="manage-table-title">
        <div className="manage-table-heading">
          <div>
            <span className="panel-eyebrow">KATALOG GAME</span>
            <h3 id="manage-table-title">Daftar data</h3>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="search"
              placeholder="Cari nama game di dataset..."
              value={catalogSearchInput}
              onChange={(e) => setCatalogSearchInput(e.target.value)}
              className="feedback-admin-search"
              aria-label="Cari nama game di dataset"
            />
            <span className="table-count">{formattedTableTotal} entri</span>
          </div>
        </div>

        {catalogError ? (
          <div className="feedback-empty-state" role="alert">
            <p style={{ marginBottom: 10 }}>{catalogError}</p>
            <button
              type="button"
              className="feedback-action-btn"
              onClick={() => setReloadKey((k) => k + 1)}
            >
              <span>Coba lagi</span>
            </button>
          </div>
        ) : (
          <>
            <div className="table-scroll">
              <table className="games-table">
                <thead>
                  <tr>
                    <th scope="col">Game</th>
                    <th scope="col">App ID</th>
                    <th scope="col">Genre</th>
                    <th scope="col">Estimasi pemilik</th>
                    <th scope="col">Tanggal rilis</th>
                    <th scope="col">Sumber</th>
                  </tr>
                </thead>
                <tbody style={{ opacity: isLoadingCatalog ? 0.55 : 1, transition: 'opacity .15s' }}>
                  {catalogData.items.length > 0 ? (
                    catalogData.items.map((g, index) => {
                      const title = g.name || g.title || 'Untitled Game';
                      const firstGenre = (g.genres && g.genres[0]) || '-';
                      const colorClass = ART_COLORS[index % ART_COLORS.length];
                      return (
                        <tr key={g.id}>
                          <td>
                            <span className="table-game">
                              <i className={`table-art ${colorClass}`}>
                                {title.trim().charAt(0).toUpperCase()}
                              </i>
                              <span>
                                <strong>{title}</strong>
                                <small>{g.developer || '-'}</small>
                              </span>
                            </span>
                          </td>
                          <td>{g.appId ?? g.id}</td>
                          <td>
                            <span className="table-genre">{firstGenre}</span>
                          </td>
                          <td>{g.owners || '-'}</td>
                          <td>{g.releaseDate || g.year || '-'}</td>
                          <td>
                            <span className="source-badge">Dataset API</span>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: '20px', color: '#8c8f9f' }}>
                        {isLoadingCatalog ? 'Memuat data dari rekdev-api…' : 'Tidak ada game yang cocok.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {catalogData.pages > 1 && (
              <div className="flex items-center justify-between mt-3 pt-3 border-t border-[#252833] text-[11px] text-[#9a9ca8]">
                <span>
                  Halaman <strong>{catalogData.page}</strong> dari {new Intl.NumberFormat('id-ID').format(catalogData.pages)}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="feedback-action-btn"
                    disabled={catalogPage <= 1 || isLoadingCatalog}
                    onClick={() => setCatalogPage((p) => Math.max(1, p - 1))}
                    style={{ opacity: catalogPage <= 1 ? 0.45 : 1 }}
                  >
                    <span>Sebelumnya</span>
                  </button>
                  <button
                    type="button"
                    className="feedback-action-btn"
                    disabled={catalogPage >= catalogData.pages || isLoadingCatalog}
                    onClick={() => setCatalogPage((p) => p + 1)}
                    style={{ opacity: catalogPage >= catalogData.pages ? 0.45 : 1 }}
                  >
                    <span>Berikutnya</span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <section className="feedback-admin-panel" aria-labelledby="feedback-panel-title">
        <div className="manage-table-heading">
          <div>
            <span className="panel-eyebrow">KOTAK MASUKAN &amp; LAPOR ISU</span>
            <h3 id="feedback-panel-title">Masukan &amp; Laporan Pengguna</h3>
            <p className="text-[11px] text-[#8c8f9f] mt-1 mb-0">
              Daftar saran fitur, laporan bug/isu, dan ulasan yang dikirim pengguna melalui tombol &quot;Beri Masukan&quot; di topbar.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="feedback-action-btn"
              onClick={fetchFeedbacks}
              title="Perbarui daftar masukan"
            >
              <span>Muat Ulang</span>
            </button>
            <span className="table-count">{filteredFeedbacks.length} masukan</span>
          </div>
        </div>

        <div className="feedback-admin-toolbar">
          <div className="feedback-filter-tabs" role="tablist" aria-label="Filter kategori masukan">
            <button
              type="button"
              role="tab"
              aria-selected={feedbackTypeFilter === 'all'}
              className={`feedback-filter-tab ${feedbackTypeFilter === 'all' ? 'active' : ''}`}
              onClick={() => setFeedbackTypeFilter('all')}
            >
              <span>Semua</span>
              <span className="feedback-tab-badge">{feedbackList.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={feedbackTypeFilter === 'suggestion'}
              className={`feedback-filter-tab ${feedbackTypeFilter === 'suggestion' ? 'active' : ''}`}
              onClick={() => setFeedbackTypeFilter('suggestion')}
            >
              <span>Saran Fitur</span>
              <span className="feedback-tab-badge">
                {feedbackList.filter((f) => f.type === 'suggestion').length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={feedbackTypeFilter === 'issue'}
              className={`feedback-filter-tab ${feedbackTypeFilter === 'issue' ? 'active' : ''}`}
              onClick={() => setFeedbackTypeFilter('issue')}
            >
              <span>Lapor Isu</span>
              <span className="feedback-tab-badge">
                {feedbackList.filter((f) => f.type === 'issue').length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={feedbackTypeFilter === 'general'}
              className={`feedback-filter-tab ${feedbackTypeFilter === 'general' ? 'active' : ''}`}
              onClick={() => setFeedbackTypeFilter('general')}
            >
              <span>Ulasan Umum</span>
              <span className="feedback-tab-badge">
                {feedbackList.filter((f) => f.type === 'general').length}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={feedbackStatusFilter}
              onChange={(e) => setFeedbackStatusFilter(e.target.value)}
              className="bg-[#12141c] border border-[#282c3c] rounded text-[11px] text-[#eeeef5] px-2.5 py-1.5 focus:border-[#c7f36b] focus:outline-none cursor-pointer"
              title="Filter berdasarkan status tindak lanjut"
            >
              <option value="all">Semua Status</option>
              <option value="unread">Belum Ditinjau</option>
              <option value="resolved">Sudah Selesai</option>
            </select>

            <input
              type="text"
              placeholder="Cari judul atau isi masukan..."
              value={feedbackSearch}
              onChange={(e) => setFeedbackSearch(e.target.value)}
              className="feedback-admin-search"
            />
          </div>
        </div>

        <div className="feedback-admin-list">
          {feedbackError && (
            <div className="feedback-alert error" role="alert">
              <span>{feedbackError}</span>
            </div>
          )}
          {isLoadingFeedback ? (
            <div className="feedback-empty-state">Memuat data masukan dari Supabase...</div>
          ) : filteredFeedbacks.length > 0 ? (
            filteredFeedbacks.map((fb) => (
              <article
                key={fb.id}
                className={`feedback-admin-card ${fb.status === 'resolved' ? 'is-resolved' : ''}`}
              >
                <div className="feedback-card-top">
                  <div className="flex items-center gap-2">
                    <span className={`feedback-badge ${fb.type}`}>
                      {fb.type === 'issue'
                        ? 'Lapor Isu'
                        : fb.type === 'suggestion'
                        ? 'Saran Fitur'
                        : 'Ulasan Umum'}
                    </span>

                    <span
                      className={`text-[9px] px-2 py-0.5 rounded font-medium border ${
                        fb.status === 'resolved'
                          ? 'bg-[#1e2a1c] text-[#a6e667] border-[#344b26]'
                          : 'bg-[#291e1c] text-[#ffb0b8] border-[#4c2d2d]'
                      }`}
                    >
                      {fb.status === 'resolved' ? 'Ditindaklanjuti' : 'Menunggu Peninjauan'}
                    </span>
                  </div>

                  <span className="feedback-card-meta">
                    <span>{formatFeedbackDate(fb.created_at)}</span>
                  </span>
                </div>

                <h4 className="feedback-card-title">{fb.title}</h4>
                <p className="feedback-card-message">{fb.message}</p>

                <div className="feedback-card-footer">
                  <div className="feedback-card-user">
                    <span>Pengirim: </span>
                    <strong>{fb.user_name || 'Pengunjung'}</strong>
                    <span className="text-[#6c6e7e]"> &lt;{fb.user_email || 'anonim@rekdev.id'}&gt;</span>
                  </div>

                  <div className="feedback-card-actions">
                    <button
                      type="button"
                      className={`feedback-action-btn ${fb.status === 'resolved' ? '' : 'resolve'}`}
                      onClick={() => handleToggleResolve(fb.id, fb.status)}
                      title={fb.status === 'resolved' ? 'Tandai belum selesai' : 'Tandai sudah ditindaklanjuti'}
                    >
                      <span>{fb.status === 'resolved' ? 'Buka Kembali' : 'Tandai Selesai'}</span>
                    </button>
                    <button
                      type="button"
                      className="feedback-action-btn delete"
                      onClick={() => handleDeleteFeedback(fb.id)}
                      title="Hapus masukan ini"
                    >
                      <span>Hapus</span>
                    </button>
                  </div>
                </div>
              </article>
            ))
          ) : (
            <div className="feedback-empty-state">
              Tidak ada masukan yang sesuai dengan filter atau pencarian saat ini.
            </div>
          )}
        </div>
      </section>

      <section className="upload-panel" aria-labelledby="upload-title">
        <div className="manage-table-heading">
          <div>
            <span className="panel-eyebrow">IMPOR DATA</span>
            <h3 id="upload-title">Unggah dataset game</h3>
          </div>
          <span className="table-count">CSV</span>
        </div>

        <div className="upload-content">
          <label
            className={`upload-dropzone ${isDragging ? 'dragging' : ''}`}
            htmlFor="steam-csv-file"
            onDragEnter={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              setIsDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files[0];
              handleFile(file);
            }}
          >
            <input
              id="steam-csv-file"
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => handleFile(e.target.files[0])}
            />
            <span className="upload-icon" aria-hidden="true">
              <Icon name="upload" />
            </span>
            <strong>Seret file CSV ke sini</strong>
            <span>
              atau <u>pilih file dari perangkat</u>
            </span>
          </label>

          <p className="upload-guidance">
            Format CSV &middot; Maksimal 10 MB &middot; Gunakan kolom dataset Steam yang didukung.
          </p>
          <p
            className="upload-feedback"
            id="upload-feedback"
            role="status"
            aria-live="polite"
            data-state={uploadState}
          >
            {uploadFeedback}
          </p>
        </div>
      </section>

      <section className="history-panel" aria-labelledby="history-title">
        <div className="manage-table-heading">
          <div>
            <span className="panel-eyebrow">AKTIVITAS</span>
            <h3 id="history-title">Riwayat pembaruan</h3>
          </div>
          <label className="history-filter">
            <span className="sr-only">Filter rentang waktu</span>
            <select
              id="history-period"
              value={historyPeriod}
              onChange={(e) => setHistoryPeriod(e.target.value)}
            >
              <option value="7">7 hari terakhir</option>
              <option value="30">30 hari terakhir</option>
              <option value="90">90 hari terakhir</option>
              <option value="all">Semua waktu</option>
            </select>
          </label>
        </div>

        <div className="history-list" id="history-list">
          {filteredHistory.length > 0 ? (
            filteredHistory.map((item) => (
              <article key={item.id} className="history-row" data-history-date={item.date}>
                <span
                  className={`history-icon ${item.type === 'edit' ? 'history-edit' : 'history-import'}`}
                >
                  <Icon name={item.type === 'edit' ? 'edit' : 'import'} />
                </span>
                <div>
                  <strong>{item.title}</strong>
                  <p>
                    {item.meta.split('·')[0]} <i>&middot;</i> {item.meta.split('·')[1]}
                  </p>
                </div>
                <time dateTime={item.date}>{item.dateFormatted}</time>
              </article>
            ))
          ) : (
            <p className="history-empty" id="history-empty">
              Tidak ada pembaruan pada rentang waktu ini.
            </p>
          )}
        </div>

        <p className="history-disclaimer">
          Riwayat ini disinkronkan langsung dengan tabel update_logs di Supabase.
        </p>
      </section>
    </section>
  );
}
