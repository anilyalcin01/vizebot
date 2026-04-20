import 'dotenv/config';
import { fetchHtml, plainText, classify, errorResult } from './_common.js';

const BLS_URLS = {
  'ES:istanbul': 'https://blsspainvisa.com/turkey/index.php',
  'ES:ankara':   'https://blsspainvisa.com/turkey/index.php',
  'ES:izmir':    'https://blsspainvisa.com/turkey/index.php',
};

const BLS_PATHS = [
  '/turkey/book_appointment.php',
  '/turkey/schedule_appointment.php',
  '/turkey/',
];

export async function checkBLS({ country, city }) {
  const key = `${country}:${city}`;
  const base = BLS_URLS[key];
  if (!base) return errorResult(`unsupported: ${key}`);

  const origin = new URL(base).origin;
  const urls = [base, ...BLS_PATHS.map(p => origin + p)];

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

  if (!anySuccess) return errorResult(lastErr || 'bls_unreachable');

  const cityRegex = new RegExp(`\\b${city}\\b`, 'i');
  const m = combinedText.match(cityRegex);
  const searchText = m
    ? combinedText.slice(Math.max(0, m.index - 200), m.index + 600)
    : combinedText;

  return classify(searchText);
}

export function blsUrlFor({ country, city }) {
  return BLS_URLS[`${country}:${city}`] || null;
}
