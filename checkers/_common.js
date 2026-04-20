import axios from 'axios';
import * as cheerio from 'cheerio';
import 'dotenv/config';

const UA = process.env.HTTP_USER_AGENT ||
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const TIMEOUT = Number(process.env.HTTP_TIMEOUT_MS || 15000);

export const BROWSER_HEADERS = {
  'User-Agent': UA,
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
  'Accept-Encoding': 'gzip, deflate, br',
  'Upgrade-Insecure-Requests': '1',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-User': '?1',
  'Sec-CH-UA': '"Chromium";v="120", "Not_A Brand";v="8"',
  'Sec-CH-UA-Mobile': '?0',
  'Sec-CH-UA-Platform': '"Linux"',
  'Cache-Control': 'no-cache',
  'Pragma': 'no-cache',
};

export async function fetchHtml(url, extraHeaders = {}) {
  const res = await axios.get(url, {
    timeout: TIMEOUT,
    maxRedirects: 5,
    headers: { ...BROWSER_HEADERS, ...extraHeaders },
    validateStatus: () => true,
  });
  return { status: res.status, data: typeof res.data === 'string' ? res.data : JSON.stringify(res.data) };
}

export function plainText(html) {
  const $ = cheerio.load(html);
  $('script, style, noscript').remove();
  return { $, text: $('body').text().replace(/\s+/g, ' ').trim() };
}

export const AVAILABLE_PATTERNS = [
  /randevu\s*(mevcut|a[çc][ıi]k|var)/i,
  /randevu\s*al(ın|abilir|mak\s+için)/i,
  /m[üu]sait\s+randevu/i,
  /appointment[s]?\s+(are\s+)?(now\s+)?available/i,
  /book\s+now/i,
  /slots?\s+open/i,
  /randevu\s+a[çc][ıi]ld[ıi]/i,
];

export const UNAVAILABLE_PATTERNS = [
  /randevu\s*(bulun|mevcut|m[üu]sait)\s*(mama|de[ğg]il)/i,
  /no\s+appointment[s]?\s+(are\s+)?available/i,
  /currently\s+not\s+(being\s+)?issued/i,
  /randevu\s*(kontenjan|kotam[ıi]z)\s*(dolmu|bitmi)/i,
  /[şs]u\s*anda\s*m[üu]sait\s*de[ğg]il/i,
  /dolu/i,
];

const DATE_RE = /\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/g;

export function parseFutureDates(text) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const cap = new Date(today); cap.setFullYear(cap.getFullYear() + 1);
  const out = [];
  for (const m of text.matchAll(DATE_RE)) {
    const [, d, mo, y] = m;
    const dt = new Date(`${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`);
    if (!isNaN(dt) && dt > today && dt < cap) out.push(dt);
  }
  out.sort((a, b) => a - b);
  return out;
}

export function snippet(text, patterns) {
  for (const p of patterns) {
    const m = text.match(p);
    if (m) {
      const idx = m.index ?? 0;
      return text.slice(Math.max(0, idx - 60), idx + 200).trim();
    }
  }
  return text.slice(0, 300);
}

export function classify(text) {
  if (UNAVAILABLE_PATTERNS.some(p => p.test(text))) {
    return { status: 'unavailable', slots_found: 0, earliest_date: null, raw: snippet(text, UNAVAILABLE_PATTERNS) };
  }
  const availSignal = AVAILABLE_PATTERNS.some(p => p.test(text));
  const dates = parseFutureDates(text);
  if (availSignal || dates.length > 0) {
    return {
      status: 'available',
      slots_found: Math.max(dates.length, availSignal ? 1 : 0),
      earliest_date: dates[0] ? dates[0].toISOString().slice(0, 10) : null,
      raw: snippet(text, AVAILABLE_PATTERNS),
    };
  }
  return { status: 'unavailable', slots_found: 0, earliest_date: null, raw: text.slice(0, 300) };
}

export function errorResult(msg, raw = null) {
  return { status: 'error', slots_found: 0, earliest_date: null, error_message: msg, raw };
}
