import 'dotenv/config';
import * as cheerio from 'cheerio';
import { fetchHtml } from './_common.js';

export function configuredChannels() {
  const raw = process.env.VIZE_CHANNELS || 'vizeonline,schengenvize,vizealarm,vikizvize';
  return raw.split(',').map(s => s.trim().replace(/^@/, '')).filter(Boolean);
}

export async function fetchChannelMessages(username) {
  const proxy = (process.env.TELEGRAM_WEB_PROXY || '').replace(/\/+$/, '');
  const direct = `https://t.me/s/${encodeURIComponent(username)}`;
  const url = proxy ? `${proxy}/s/${encodeURIComponent(username)}` : direct;
  const { status, data } = await fetchHtml(url);
  if (status !== 200) throw new Error(`HTTP ${status} @ ${url}`);

  const $ = cheerio.load(data);
  const title = $('.tgme_channel_info_header_title').first().text().trim()
    || $('meta[property="og:title"]').attr('content') || null;

  const msgs = [];
  $('.tgme_widget_message').each((_, el) => {
    const post = $(el).attr('data-post') || '';
    const m = post.match(/\/(\d+)$/);
    if (!m) return;
    const messageId = Number(m[1]);
    const text = $(el).find('.tgme_widget_message_text').first().text().replace(/\s+/g, ' ').trim();
    const dateIso = $(el).find('.tgme_widget_message_date time').first().attr('datetime') || null;
    msgs.push({
      message_id: messageId,
      text,
      link: `https://t.me/${username}/${messageId}`,
      date: dateIso,
    });
  });
  msgs.sort((a, b) => a.message_id - b.message_id);
  return { title, messages: msgs };
}

// JS /i flag doesn't fold Turkish İ→i, so we normalize text to tr-locale lowercase before matching.
const COUNTRY_PATTERNS = {
  DE: [/\balmanya\b/, /\bgermany\b/, /\bdeutschland\b/, /🇩🇪/u],
  FR: [/\bfransa\b/, /\bfrance\b/, /🇫🇷/u],
  IT: [/\bitaly[ae]?\b/, /\bitalia\b/, /🇮🇹/u],
  NL: [/\bhollanda\b/, /\bnetherlands?\b/, /\bnederland\b/, /🇳🇱/u],
  ES: [/\bispanya\b/, /\bspain\b/, /\bespa[nñ]a\b/, /🇪🇸/u],
};

const CITY_PATTERNS = {
  istanbul: [/\bistanbul\b/],
  ankara:   [/\bankara\b/],
  izmir:    [/\bizmir\b/],
  antalya:  [/\bantalya\b/],
  bursa:    [/\bbursa\b/],
  gaziantep:[/\bgaziantep\b/],
};

const AVAIL_PATTERNS = [
  /randevu\s+a[çc][ıi]ld[ıi]/,
  /randevu\s+(var|mevcut|a[çc][ıi]k)/,
  /yeni\s+randevu/,
  /slot\s*(a[çc][ıi]ld|var|open|available)/,
  /m[üu]sait\s+randevu/,
  /appointment[s]?\s+(now\s+)?available/,
  /bo[şs]\s+kontenjan/,
  /randevular?\s+a[çc][ıi]ld/,
];

function norm(s) {
  return s.toLocaleLowerCase('tr').normalize('NFC');
}

export function detectSignal(text) {
  if (!text) return null;
  const t = norm(text);
  if (!AVAIL_PATTERNS.some(p => p.test(t))) return null;

  const countries = [];
  for (const [code, pats] of Object.entries(COUNTRY_PATTERNS)) {
    if (pats.some(p => p.test(t))) countries.push(code);
  }
  if (!countries.length) return null;

  const cities = [];
  for (const [name, pats] of Object.entries(CITY_PATTERNS)) {
    if (pats.some(p => p.test(t))) cities.push(name);
  }
  return { countries, cities };
}
