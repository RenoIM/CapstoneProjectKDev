// Pemanggil API katalog dan statistik (rekdev-api): /games, /facets, /stats.
const API_URL = (import.meta.env.VITE_REC_API_URL || 'http://localhost:8000').replace(/\/$/, '');
const TIMEOUT_MS = 20000;

async function request(path, params = {}, signal) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== '' && value !== null && value !== undefined) query.set(key, String(value));
  });
  const qs = query.toString();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  signal?.addEventListener('abort', () => controller.abort());

  try {
    const res = await fetch(`${API_URL}${path}${qs ? `?${qs}` : ''}`, { signal: controller.signal });
    if (!res.ok) {
      let detail = '';
      try {
        const body = await res.json();
        detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
      } catch {
        /* respons bukan JSON */
      }
      throw new Error(detail || `Server menjawab ${res.status}`);
    }
    return await res.json();
  } catch (err) {
    if (signal?.aborted) throw err; // dibatalkan oleh pemanggil (mis. pencarian baru), bukan error
    if (err.name === 'AbortError') {
      throw new Error('Server tidak menjawab. Pastikan rekdev-api sedang berjalan.');
    }
    if (err instanceof TypeError) {
      throw new Error(
        `Tidak bisa menghubungi server di ${API_URL}. ` +
          'Periksa apakah rekdev-api berjalan dan ALLOWED_ORIGINS sudah memuat alamat website ini.'
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// params: { q, genre, tag, sort, page, page_size }
export const fetchCatalog = (params, signal) => request('/games', params, signal);
export const fetchFacets = (signal) => request('/facets', {}, signal);
export const fetchStats = (signal) => request('/stats', {}, signal);

// Cari genre/tag di SELURUH data (kind: 'genres' | 'tags'), bukan hanya yang terpopuler
export const searchFacets = (kind, q, limit, signal) =>
  request('/facets/search', { kind, q, limit }, signal).then((res) => res.items || []);

// ---- format angka (dipakai Library dan Dashboard) ---------------------------
const nf = (max = 1) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: max });

export function formatCompact(count) {
  const n = Number(count) || 0;
  if (n >= 1e9) return `${nf().format(n / 1e9)} M`;
  if (n >= 1e6) return `${nf().format(n / 1e6)} jt`;
  if (n >= 1e3) return `${nf().format(n / 1e3)} rb`;
  return nf(0).format(n);
}

export function formatPrice(price) {
  if (price === null || price === undefined || price === '') return '-';
  const n = Number(price);
  if (Number.isNaN(n)) return String(price);
  return n === 0 ? 'Gratis' : `$${n.toFixed(2)}`;
}