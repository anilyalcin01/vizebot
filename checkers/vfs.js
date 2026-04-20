import 'dotenv/config';
import { fetchHtml, plainText, classify, errorResult } from './_common.js';

const VFS_URLS = {
  'FR:istanbul': 'https://visa.vfsglobal.com/tur/tr/fra',
  'FR:ankara':   'https://visa.vfsglobal.com/tur/tr/fra',
  'FR:izmir':    'https://visa.vfsglobal.com/tur/tr/fra',
  'NL:istanbul': 'https://visa.vfsglobal.com/tur/tr/nld',
  'NL:ankara':   'https://visa.vfsglobal.com/tur/tr/nld',
};

export async function checkVFS({ country, city }) {
  const key = `${country}:${city}`;
  const url = VFS_URLS[key];
  if (!url) return errorResult(`unsupported: ${key}`);

  try {
    const { status, data } = await fetchHtml(url);
    if (status !== 200) return errorResult(`HTTP ${status}`, data.slice(0, 500));
    const { text } = plainText(data);
    return classify(text);
  } catch (err) {
    return errorResult(err.code || err.message);
  }
}

export function checkUrlFor({ country, city }) {
  return VFS_URLS[`${country}:${city}`] || null;
}
