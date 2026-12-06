import { supabase } from './supabase';

// Tabel dataset terbaru di Supabase (nama persis, huruf besar/kecil berpengaruh)
export const DATASET_TABLE = 'DatasetGamessteamAman';

const normKey = (k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, '');

// Kandidat nama kolom (sudah dinormalisasi: huruf kecil, tanpa spasi/underscore)
const CANDIDATES = {
  id: ['appid', 'id'],
  name: ['name', 'title', 'gamename'],
  genres: ['genres', 'genre'],
  tags: ['tags', 'tag'],
  description: ['shortdescription', 'description', 'aboutthegame', 'detaileddescription'],
  price: ['price', 'priceusd'],
  release: ['releasedate', 'releaseyear'],
  developer: ['developers', 'developer'],
  owners: ['estimatedowners', 'ownersestimated', 'owners'],
};

// Cocokkan kolom nyata di tabel dengan kandidat di atas
export function detectColumns(sampleRow) {
  const byNorm = {};
  Object.keys(sampleRow || {}).forEach((k) => {
    byNorm[normKey(k)] = k;
  });
  const cols = {};
  Object.entries(CANDIDATES).forEach(([field, list]) => {
    const hit = list.find((c) => byNorm[c]);
    cols[field] = hit ? byNorm[hit] : null;
  });
  cols._isArrayGenres = Array.isArray(sampleRow?.[cols.genres]);
  cols._isArrayTags = Array.isArray(sampleRow?.[cols.tags]);
  return cols;
}

// Genres/tags bisa berupa array, JSON, dict ala Python, atau teks dipisah koma
function toList(value) {
  if (value == null || value === '') return [];
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  if (typeof value === 'object') return Object.keys(value);
  const str = String(value).trim();
  if (str.startsWith('[')) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) return parsed.map((v) => String(v).trim()).filter(Boolean);
    } catch {
      /* lanjut ke pemisah koma */
    }
  }
  if (str.startsWith('{')) {
    const keys = [...str.matchAll(/['"]([^'"]+)['"]\s*:/g)].map((m) => m[1]);
    if (keys.length) return keys;
  }
  return str.replace(/^[\[\]{}]|[\[\]{}]$/g, '').split(/[,;|]/).map((s) => s.replace(/^['"]|['"]$/g, '').trim()).filter(Boolean);
}

// "Estimated owners" biasanya berbentuk "0 - 20000": ambil nilai tengahnya
function parseOwners(value) {
  if (value == null || value === '') return 0;
  if (typeof value === 'number') return value;
  const nums = String(value).match(/\d[\d.,]*/g);
  if (!nums) return 0;
  const vals = nums.map((n) => Number(n.replace(/,/g, ''))).filter((n) => !Number.isNaN(n));
  if (!vals.length) return 0;
  return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
}

export function normalizeRow(row, cols) {
  const get = (field) => (cols[field] ? row[cols[field]] : undefined);
  const genres = toList(get('genres'));
  const tags = toList(get('tags'));
  const price = Number(get('price')) || 0;
  const release = get('release');
  const yearMatch = release != null ? String(release).match(/\d{4}/) : null;

  return {
    id: get('id') ?? row.id,
    appId: get('id') != null ? String(get('id')) : undefined,
    name: get('name') || 'Untitled Game',
    description: get('description') || '',
    developer: toList(get('developer')).join(', ') || '-',
    genres: genres.length ? genres : ['Lainnya'],
    tags,
    price,
    release_date: release != null ? String(release) : '',
    year: yearMatch ? Number(yearMatch[0]) : null,
    owners: parseOwners(get('owners')),
  };
}

// Ambil satu sampel baris untuk mendeteksi nama kolom
export async function fetchColumns() {
  const { data, error } = await supabase.from(DATASET_TABLE).select('*').limit(1);
  if (error) throw error;
  if (!data || data.length === 0) return { cols: null, empty: true };
  return { cols: detectColumns(data[0]), empty: false };
}

// Ambil satu halaman data (paginasi + pencarian + filter dilakukan di server)
export async function fetchDatasetPage({ cols, page, pageSize, search, genre, tag }) {
  let query = supabase.from(DATASET_TABLE).select('*');

  if (search && cols.name) query = query.ilike(cols.name, `%${search}%`);

  if (genre && cols.genres) {
    query = cols._isArrayGenres
      ? query.contains(cols.genres, [genre])
      : query.ilike(cols.genres, `%${genre}%`);
  }
  if (tag && cols.tags) {
    query = cols._isArrayTags
      ? query.contains(cols.tags, [tag])
      : query.ilike(cols.tags, `%${tag}%`);
  }

  const orderCol = cols.id || cols.name;
  if (orderCol) query = query.order(orderCol, { ascending: true });

  const from = page * pageSize;
  const { data, error } = await query.range(from, from + pageSize - 1);
  if (error) throw error;

  return {
    rows: (data || []).map((r) => normalizeRow(r, cols)),
    hasMore: (data || []).length === pageSize,
  };
}
