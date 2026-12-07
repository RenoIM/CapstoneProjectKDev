import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom'; // Menggunakan Portal agar modal dirender langsung di <body>
import { useApp } from '../../context/AppContext';
import { supabase } from '../../lib/supabase';


export function FeedbackModal({ isOpen, onClose }) {
  const { userEmail, isLoggedIn, userName } = useApp();

  // State Formulir Masukan
  const [feedbackType, setFeedbackType] = useState('suggestion'); // 'suggestion' | 'issue' | 'general'
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState({ type: '', text: '' });
  const [isSuccess, setIsSuccess] = useState(false);

  // Inisialisasi email & reset form saat modal dibuka
  useEffect(() => {
    if (isOpen) {
      setEmail(userEmail || '');
      setTitle('');
      setMessage('');
      setFeedbackType('suggestion');
      setStatusMessage({ type: '', text: '' });
      setIsSuccess(false);
    }
  }, [isOpen, userEmail]);

  // Kunci scroll halaman belakang saat modal aktif
  useEffect(() => {
    if (isOpen) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [isOpen]);

  if (!isOpen) return null;

  // Handle Pengiriman Masukan
  const handleSubmit = async (e) => {
    e.preventDefault();

    // Validasi input
    if (!title.trim() || title.trim().length < 3) {
      setStatusMessage({ type: 'error', text: 'Judul masukan wajib diisi minimal 3 karakter.' });
      return;
    }

    if (!message.trim() || message.trim().length < 10) {
      setStatusMessage({ type: 'error', text: 'Detail masukan minimal 10 karakter agar dapat kami pahami.' });
      return;
    }

    setIsSubmitting(true);
    setStatusMessage({ type: '', text: '' });

    const feedbackPayload = {
      type: feedbackType,
      title: title.trim(),
      message: message.trim(),
      user_email: email.trim() || (isLoggedIn ? userEmail : 'anonim@rekdev.id'),
      user_name: userName || (isLoggedIn ? 'Developer Terdaftar' : 'Pengunjung'),
      created_at: new Date().toISOString(),
      status: 'unread'
    };

    try {
      const { error } = await supabase.from('feedback').insert([feedbackPayload]);
      if (error) {
        throw error;
      }

      // Tampilkan status sukses
      setIsSuccess(true);
      setStatusMessage({
        type: 'success',
        text: 'Masukan berhasil dikirim. Terima kasih telah membantu pengembangan RekDev!'
      });
    } catch (err) {
      console.error('Error mengirim feedback :', err);
      setStatusMessage({
        type: 'error',
        text: err?.message
          ? `Gagal menyimpan ke Supabase: ${err.message}`
          : 'Terjadi kendala saat menyimpan masukan ke Supabase. Pastikan tabel feedback sudah dibuat.'
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Konten Modal (Ditempatkan langsung di document.body via Portal)
  const modalContent = (
    <div
      className="modal-overlay"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        zIndex: 99999,
        background: 'rgba(8, 10, 16, 0.82)',
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px 16px',
        overflowY: 'auto',
        boxSizing: 'border-box'
      }}
      onClick={(e) => {
        // Klik di luar area card akan menutup dialog
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
    >
      <div
        className="feedback-modal-card"
        style={{
          margin: 'auto',
          width: '100%',
          maxWidth: '500px',
          maxHeight: 'calc(100vh - 40px)',
          background: '#161822',
          border: '1px solid #282c3c',
          borderRadius: '10px',
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.7)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden'
        }}
      >
        {/* Header Modal */}
        <div className="feedback-modal-header">
          <div>
            <h2 id="feedback-modal-title" className="feedback-title">
              Beri Masukan &amp; Lapor Isu
            </h2>
            <p className="feedback-subtitle">
              Saran fitur baru, laporan bug sistem, atau ulasan umum
            </p>
          </div>

          <button
            type="button"
            className="feedback-close-btn"
            onClick={onClose}
            aria-label="Tutup dialog"
            disabled={isSubmitting}
          >
            &times;
          </button>
        </div>

        {/* Tampilan jika Pengiriman Berhasil  */}
        {isSuccess ? (
          <div className="feedback-success-body">
            <h3>Masukan Terkirim</h3>
            <p>{statusMessage.text}</p>
            <button
              type="button"
              className="feedback-submit-btn mt-3"
              onClick={onClose}
            >
              Selesai
            </button>
          </div>
        ) : (
          /* Formulir Masukan */
          <form
            onSubmit={handleSubmit}
            className="feedback-form"
            style={{
              overflowY: 'auto',
              maxHeight: 'calc(100vh - 130px)',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '15px'
            }}
          >
            {/* Pesan Kesalahan Validasi */}
            {statusMessage.text && statusMessage.type === 'error' && (
              <div className="feedback-alert error" role="alert">
                <span>{statusMessage.text}</span>
              </div>
            )}

            {/* Pilihan Kategori Masukan */}
            <div className="form-group">
              <label className="form-label font-medium text-[11px] text-[#c5c8d6] block mb-1.5">
                Kategori Masukan
              </label>
              <div className="feedback-type-grid" role="radiogroup" aria-label="Kategori masukan">
                <button
                  type="button"
                  className={`feedback-type-btn ${feedbackType === 'suggestion' ? 'active' : ''}`}
                  onClick={() => setFeedbackType('suggestion')}
                  aria-pressed={feedbackType === 'suggestion'}
                >
                  Saran Fitur
                </button>

                <button
                  type="button"
                  className={`feedback-type-btn ${feedbackType === 'issue' ? 'active' : ''}`}
                  onClick={() => setFeedbackType('issue')}
                  aria-pressed={feedbackType === 'issue'}
                >
                  Lapor Isu / Bug
                </button>

                <button
                  type="button"
                  className={`feedback-type-btn ${feedbackType === 'general' ? 'active' : ''}`}
                  onClick={() => setFeedbackType('general')}
                  aria-pressed={feedbackType === 'general'}
                >
                  Ulasan Umum
                </button>
              </div>
            </div>

            {/* Judul Masukan */}
            <div className="form-group">
              <label htmlFor="feedback-title" className="form-label font-medium text-[11px] text-[#c5c8d6] block mb-1.5">
                Judul Singkat <span className="text-[#c7f36b]">*</span>
              </label>
              <input
                id="feedback-title"
                type="text"
                className="feedback-input"
                placeholder={
                  feedbackType === 'issue'
                    ? 'Contoh: Tabel tidak merespons saat mengganti filter'
                    : 'Contoh: Tambahkan filter kisaran harga Steam'
                }
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={100}
                required
              />
            </div>

            {/* Detail Pesan / Penjelasan */}
            <div className="form-group">
              <label htmlFor="feedback-message" className="form-label font-medium text-[11px] text-[#c5c8d6] block mb-1.5">
                Detail Penjelasan <span className="text-[#c7f36b]">*</span>
              </label>
              <textarea
                id="feedback-message"
                className="feedback-textarea"
                placeholder={
                  feedbackType === 'issue'
                    ? 'Jelaskan kronologi kendala atau pesan kesalahan yang muncul...'
                    : 'Jelaskan kebutuhan fitur dan manfaatnya untuk riset game Anda...'
                }
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={4}
                minLength={10}
                maxLength={600}
                required
              />
              <div className="flex justify-between items-center mt-1">
                <span className="text-[10px] text-[#707382]">Jelaskan sejelas dan seringkas mungkin</span>
                <span className="feedback-char-count">{message.length}/600</span>
              </div>
            </div>

            {/* Email Kontak Pengirim (Opsional) */}
            <div className="form-group">
              <label htmlFor="feedback-email" className="form-label font-medium text-[11px] text-[#c5c8d6] block mb-1.5">
                Email Kontak <span className="text-[10px] text-[#787b8d] font-normal">(Opsional jika ingin menerima balasan)</span>
              </label>
              <input
                id="feedback-email"
                type="email"
                className="feedback-input"
                placeholder="nama@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            {/* Tombol Aksi Bawah */}
            <div className="feedback-modal-actions pt-2 mt-1 border-t border-[#232736]">
              <button
                type="button"
                className="feedback-cancel-btn"
                onClick={onClose}
                disabled={isSubmitting}
              >
                Batal
              </button>
              <button
                type="submit"
                className="feedback-submit-btn"
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Mengirim...' : 'Kirim Masukan'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );

  // Render modal ke luar dari DOM parent menggunakan Portal
  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}
