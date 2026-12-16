// Pemanggil API rekomendasi (rekdev-api).
// Alamat API diatur di file .env proyek React:  VITE_REC_API_URL=http://localhost:8000
const API_URL = (import.meta.env.VITE_REC_API_URL || 'http://localhost:8000').replace(/\/$/, '');

const TIMEOUT_MS = 20000;

export async function fetchRecommendations({ genres, tags, description, topK = 20, signal }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  // bila pemanggil membatalkan, teruskan pembatalan ke fetch
  signal?.addEventListener('abort', () => controller.abort());

  try {
    const res = await fetch(`${API_URL}/recommend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ genres, tags, description, top_k: topK }),
      signal: controller.signal,
    });

    if (!res.ok) {
      let detail = '';
      try {
        const body = await res.json();
        detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
      } catch {
        /* abaikan: respons bukan JSON */
      }
      throw new Error(detail || `Server rekomendasi menjawab ${res.status}`);
    }
    return await res.json(); // { results: [...], meta: {...} }
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('Server rekomendasi tidak menjawab. Pastikan rekdev-api sedang berjalan.');
    }
    if (err instanceof TypeError) {
      // fetch gagal total: server mati, alamat salah, atau diblokir CORS
      throw new Error(
        `Tidak bisa menghubungi server rekomendasi di ${API_URL}. ` +
          'Periksa apakah rekdev-api berjalan dan ALLOWED_ORIGINS sudah memuat alamat website ini.'
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// [v3.2] Pemanggil API Analisis Pasar berbasis konsep (/market-analysis)
export async function fetchMarketAnalysis({ genres = [], tags = [], description = '', signal } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  signal?.addEventListener('abort', () => controller.abort());

  try {
    const res = await fetch(`${API_URL}/market-analysis`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ genres, tags, description }),
      signal: controller.signal,
    });

    if (!res.ok) {
      let detail = '';
      try {
        const body = await res.json();
        detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
      } catch {
        /* abaikan */
      }
      throw new Error(detail || `Server analisis pasar menjawab ${res.status}`);
    }
    return await res.json();
  } catch (err) {
    if (signal?.aborted) throw err;
    if (err.name === 'AbortError') {
      throw new Error('Server tidak menjawab. Pastikan rekdev-api sedang berjalan.');
    }
    if (err instanceof TypeError) {
      throw new Error(
        `Tidak bisa menghubungi server analisis pasar di ${API_URL}. ` +
          'Periksa apakah rekdev-api berjalan dan ALLOWED_ORIGINS sudah memuat alamat website ini.'
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
