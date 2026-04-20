import 'dotenv/config';
import { fetchHtml, plainText, classify, errorResult, parseFutureDates, snippet, AVAILABLE_PATTERNS, UNAVAILABLE_PATTERNS } from './_common.js';

const DEFAULT_TRACKERS = [
  process.env.TRACKER_URL_1 || 'https://vize.konsolosluk.net/',
  process.env.TRACKER_URL_2 || '',
].filter(Boolean);

const COUNTRY_LABELS = {
  FR: ['fransa', 'france', 'fra'],
  NL: ['hollanda', 'netherlands', 'nederland', 'nld'],
  DE: ['almanya', 'germany', 'deutschland', 'deu'],
  IT: ['italya', 'italy', 'italia', 'ita'],
  ES: ['ispanya', 'spain', 'españa', 'esp'],
};

const CITY_LABELS = {
  istanbul: ['istanbul', 'i̇stanbul'],
  ankara: ['ankara'],
  izmir: ['izmir', 'i̇zmir'],
  antalya: ['antalya'],
  bursa: ['bursa'],
  gaziantep: ['gaziantep'],
};

function findRowForCountryCity(text, country, city) {
  const clabels = COUNTRY_LABELS[country] || [];
  const citylabels = CITY_LABELS[city] || [city];
  const lower = text.toLowerCase();
  for (const cl of clabels) {
    let from = 0;
    while (true) {
      const idx = lower.indexOf(cl, from);
      if (idx === -1) break;
      const window = lower.slice(idx, idx + 500);
      if (citylabels.some(cc => window.includes(cc))) {
        return text.slice(idx, idx + 500);
      }
      from = idx + cl.length;
    }
  }
  return null;
}

export async function checkTracker({ country, city }) {
  if (!DEFAULT_TRACKERS.length) return errorResult('no_tracker_configured');

  let lastErr = null;
  for (const url of DEFAULT_TRACKERS) {
    try {
      const { status, data } = await fetchHtml(url);
      if (status !== 200) { lastErr = `HTTP ${status} @ ${url}`; continue; }
      const { text } = plainText(data);
      const row = findRowForCountryCity(text, country, city);
      if (!row) { lastErr = `no_row @ ${url}`; continue; }

      if (UNAVAILABLE_PATTERNS.some(p => p.test(row))) {
        return { status: 'unavailable', slots_found: 0, earliest_date: null, raw: snippet(row, UNAVAILABLE_PATTERNS) };
      }
      const availSignal = AVAILABLE_PATTERNS.some(p => p.test(row));
      const dates = parseFutureDates(row);
      if (availSignal || dates.length > 0) {
        return {
          status: 'available',
          slots_found: Math.max(dates.length, availSignal ? 1 : 0),
          earliest_date: dates[0] ? dates[0].toISOString().slice(0, 10) : null,
          raw: snippet(row, AVAILABLE_PATTERNS),
        };
      }
      return classify(row);
    } catch (err) {
      lastErr = err.code || err.message;
    }
  }
  return errorResult(lastErr || 'tracker_failed');
}
