import 'dotenv/config';
import { fetchHtml, plainText, classify, errorResult } from './_common.js';

const IDATA_URLS = {
  'DE:istanbul': 'https://de-tr.idata.com.tr/tr',
  'DE:ankara':   'https://de-tr.idata.com.tr/tr',
  'DE:izmir':    'https://de-tr.idata.com.tr/tr',
  'DE:antalya':  'https://de-tr.idata.com.tr/tr',
  'DE:bursa':    'https://de-tr.idata.com.tr/tr',
  'DE:gaziantep':'https://de-tr.idata.com.tr/tr',
  'IT:istanbul': 'https://ita-tr.idata.com.tr/tr',
  'IT:ankara':   'https://ita-tr.idata.com.tr/tr',
  'IT:izmir':    'https://ita-tr.idata.com.tr/tr',
};

const APPOINTMENT_PATHS = ['/tr/randevu-al', '/tr/randevu', '/tr/online-randevu'];

export async function checkIDATA({ country, city }) {
  const key = `${country}:${city}`;
  const base = IDATA_URLS[key];
  if (!base) return errorResult(`unsupported: ${key}`);

  const origin = new URL(base).origin;
  const urls = [base, ...APPOINTMENT_PATHS.map(p => origin + p)];

  let combinedText = '';
  let anySuccess = false;
  let lastErr = null;

  for (const url of urls) {
    try {
      const { status, data } = await fetchHtml(url);
      if (status !== 200) { lastErr = `HTTP ${status} @ ${url}`; continue; }
      anySuccess = true;
      const { text } = plainText(data);
      combinedText += ' ' + text;
    } catch (err) {
      lastErr = err.code || err.message;
    }
  }

  if (!anySuccess) return errorResult(lastErr || 'idata_unreachable');

  const cityRegex = new RegExp(`\\b${city}\\b`, 'i');
  const cityMatch = combinedText.match(cityRegex);
  const searchText = cityMatch
    ? combinedText.slice(Math.max(0, cityMatch.index - 200), cityMatch.index + 600)
    : combinedText;

  return classify(searchText);
}

export function idataUrlFor({ country, city }) {
  return IDATA_URLS[`${country}:${city}`] || null;
}
