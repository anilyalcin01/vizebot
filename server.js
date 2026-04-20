import express from 'express';
import cron from 'node-cron';
import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './db.js';
import { sendToTelegram, telegramReady } from './notify.js';
import { configuredChannels, fetchChannelMessages, detectSignal } from './checkers/channels.js';

const PORT = Number(process.env.PORT || 3043);
const INTERVAL = process.env.CHECK_INTERVAL_CRON || '*/10 * * * *';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.use(express.json({ limit: '256kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ============ Helpers ============
const COUNTRY_NAMES = {
  FR: { name: 'Fransa', flag: '🇫🇷' },
  NL: { name: 'Hollanda', flag: '🇳🇱' },
  DE: { name: 'Almanya', flag: '🇩🇪' },
  IT: { name: 'İtalya', flag: '🇮🇹' },
  ES: { name: 'İspanya', flag: '🇪🇸' },
};
const SUPPORTED = {
  FR: ['istanbul','ankara','izmir'],
  NL: ['istanbul','ankara'],
  DE: ['istanbul','ankara','izmir','antalya','bursa','gaziantep'],
  IT: ['istanbul','ankara','izmir'],
  ES: ['istanbul','ankara','izmir'],
};

function validateWatch({ country, city, visa_type }) {
  if (!country || !SUPPORTED[country]) return 'unsupported_country';
  if (!city || !SUPPORTED[country].includes(city)) return 'unsupported_city';
  if (visa_type && !['schengen','national'].includes(visa_type)) return 'invalid_visa_type';
  return null;
}
function prettyLocation(country, city) {
  const info = COUNTRY_NAMES[country] || { name: country, flag: '' };
  const cityPretty = city.charAt(0).toLocaleUpperCase('tr-TR') + city.slice(1);
  return `${info.flag} ${info.name} · ${cityPretty}`;
}

// ============ Channel seeding ============
async function ensureSeededChannels() {
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM vizebot_channels');
  if (rows[0].n > 0) return;
  for (const username of configuredChannels()) {
    await pool.query(
      `INSERT INTO vizebot_channels (username) VALUES ($1) ON CONFLICT (username) DO NOTHING`,
      [username],
    );
  }
  console.log(`[vizebot] seeded ${configuredChannels().length} channels from VIZE_CHANNELS`);
}

// ============ API ============
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    telegram: telegramReady,
    port: PORT,
    interval: INTERVAL,
    proxy: !!process.env.TELEGRAM_WEB_PROXY,
  });
});

app.post('/api/watch', async (req, res) => {
  const { telegram_chat_id, country, city, visa_type = 'schengen' } = req.body || {};
  if (!telegram_chat_id) return res.status(400).json({ error: 'telegram_chat_id required' });
  const err = validateWatch({ country, city, visa_type });
  if (err) return res.status(400).json({ error: err, supported: SUPPORTED });

  try {
    const { rows } = await pool.query(
      `INSERT INTO vizebot_watches (telegram_chat_id, country, city, visa_type)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (telegram_chat_id, country, city, visa_type) WHERE is_active
       DO UPDATE SET created_at = vizebot_watches.created_at
       RETURNING *`,
      [telegram_chat_id, country, city, visa_type],
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/watches/:chatId', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT w.*, (
       SELECT json_build_object('signal_id', n.signal_id, 'sent_at', n.sent_at)
       FROM vizebot_notifications n WHERE n.watch_id = w.id
       ORDER BY n.sent_at DESC LIMIT 1
     ) AS last_notification
     FROM vizebot_watches w
     WHERE w.telegram_chat_id = $1 AND w.is_active
     ORDER BY w.created_at DESC`,
    [req.params.chatId],
  );
  res.json(rows);
});

app.delete('/api/watch/:id', async (req, res) => {
  const { rowCount } = await pool.query(
    'UPDATE vizebot_watches SET is_active = FALSE WHERE id = $1',
    [req.params.id],
  );
  if (!rowCount) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});

app.get('/api/channels', async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT id, username, title, last_message_id, last_scanned_at, is_active, created_at,
            (SELECT count(*)::int FROM vizebot_signals s WHERE s.channel = c.username) AS signal_count
     FROM vizebot_channels c ORDER BY is_active DESC, username ASC`,
  );
  res.json(rows);
});

app.post('/api/channel', async (req, res) => {
  const username = String(req.body?.username || '').trim().replace(/^@/, '');
  if (!/^[a-z0-9_]{3,64}$/i.test(username)) return res.status(400).json({ error: 'invalid_username' });
  const { rows } = await pool.query(
    `INSERT INTO vizebot_channels (username) VALUES ($1)
     ON CONFLICT (username) DO UPDATE SET is_active = TRUE RETURNING *`,
    [username],
  );
  res.status(201).json(rows[0]);
});

app.delete('/api/channel/:id', async (req, res) => {
  const { rowCount } = await pool.query(
    'UPDATE vizebot_channels SET is_active = FALSE WHERE id = $1',
    [req.params.id],
  );
  if (!rowCount) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});

app.get('/api/signals', async (req, res) => {
  const limit = Math.min(Number(req.query.limit || 50), 200);
  const { rows } = await pool.query(
    `SELECT id, channel, message_id, country, city, text, link, message_at, detected_at
     FROM vizebot_signals ORDER BY detected_at DESC LIMIT $1`,
    [limit],
  );
  res.json(rows);
});

app.get('/api/status', async (_req, res) => {
  const [{ rows: watches }, { rows: signals }, { rows: channels }] = await Promise.all([
    pool.query(`SELECT country, city, count(*)::int AS watch_count
                FROM vizebot_watches WHERE is_active GROUP BY country, city`),
    pool.query(`SELECT country, city, count(*)::int AS signal_count, max(detected_at) AS last_at
                FROM vizebot_signals GROUP BY country, city`),
    pool.query(`SELECT count(*)::int AS n FROM vizebot_channels WHERE is_active`),
  ]);
  res.json({ watches, signals, active_channels: channels[0]?.n || 0 });
});

app.post('/api/scan-now', async (_req, res) => {
  try {
    const r = await runCycle();
    res.json(r);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ============ Scan / Notify Pipeline ============
async function scanChannel(row) {
  const { id, username, last_message_id } = row;
  const since = last_message_id || 0;
  let title = row.title;
  let fetched;
  try {
    fetched = await fetchChannelMessages(username);
  } catch (err) {
    console.error(`[vizebot] ch=${username} fetch failed:`, err.message);
    await pool.query('UPDATE vizebot_channels SET last_scanned_at = now() WHERE id = $1', [id]);
    return { channel: username, error: err.message, new_signals: 0 };
  }
  if (fetched.title && fetched.title !== title) {
    title = fetched.title;
    await pool.query('UPDATE vizebot_channels SET title = $1 WHERE id = $2', [title, id]);
  }

  const newMessages = fetched.messages.filter(m => m.message_id > since);
  let signalCount = 0;
  let maxSeen = since;

  for (const msg of newMessages) {
    if (msg.message_id > maxSeen) maxSeen = msg.message_id;
    const sig = detectSignal(msg.text);
    if (!sig) continue;

    const cities = sig.cities.length ? sig.cities : [null];
    for (const country of sig.countries) {
      for (const city of cities) {
        const { rows: inserted } = await pool.query(
          `INSERT INTO vizebot_signals (channel, message_id, country, city, text, link, message_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT DO NOTHING RETURNING *`,
          [username, msg.message_id, country, city, msg.text.slice(0, 1000), msg.link, msg.date],
        );
        if (!inserted.length) continue;
        signalCount++;
        await notifyMatchingWatches(inserted[0]);
      }
    }
  }

  await pool.query(
    `UPDATE vizebot_channels SET last_message_id = GREATEST(COALESCE(last_message_id,0), $1),
                                  last_scanned_at = now() WHERE id = $2`,
    [maxSeen, id],
  );
  return { channel: username, scanned: newMessages.length, new_signals: signalCount };
}

async function notifyMatchingWatches(signal) {
  const cityClause = signal.city ? 'AND city = $2' : '';
  const params = signal.city ? [signal.country, signal.city] : [signal.country];
  const { rows: watches } = await pool.query(
    `SELECT * FROM vizebot_watches
     WHERE is_active AND country = $1 ${cityClause}`,
    params,
  );

  for (const w of watches) {
    const { rows: dup } = await pool.query(
      `SELECT 1 FROM vizebot_notifications WHERE watch_id = $1 AND signal_id = $2 LIMIT 1`,
      [w.id, signal.id],
    );
    if (dup.length) continue;

    const loc = prettyLocation(w.country, signal.city || w.city);
    const when = signal.message_at
      ? new Date(signal.message_at).toLocaleString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
      : new Date().toLocaleString('tr-TR');
    const preview = (signal.text || '').slice(0, 200);
    const msg = `${loc} vize randevusu açılmış olabilir!\n📢 Kaynak: @${signal.channel}\n📝 ${preview}${signal.text.length > 200 ? '…' : ''}\n🔗 ${signal.link}\n⏰ ${when}`;
    const send = await sendToTelegram(w.telegram_chat_id, msg, { disable_web_page_preview: false });
    if (send.success) {
      await pool.query(
        `INSERT INTO vizebot_notifications (watch_id, signal_id, message) VALUES ($1,$2,$3)`,
        [w.id, signal.id, msg],
      );
      await pool.query(`UPDATE vizebot_watches SET last_notified_at = now() WHERE id = $1`, [w.id]);
    }
  }
}

export async function runCycle() {
  const { rows: channels } = await pool.query(
    `SELECT * FROM vizebot_channels WHERE is_active ORDER BY COALESCE(last_scanned_at, 'epoch') ASC`,
  );
  console.log(`[vizebot] cycle: ${channels.length} aktif kanal`);
  const results = [];
  for (const ch of channels) {
    const r = await scanChannel(ch);
    results.push(r);
    console.log(`[vizebot] ch=${ch.username} →`, JSON.stringify(r));
    await new Promise(r => setTimeout(r, 1500));
  }
  return { channels: results };
}

// ============ Start ============
app.listen(PORT, async () => {
  console.log(`[vizebot] http://localhost:${PORT}  telegram=${telegramReady}  interval=${INTERVAL}  proxy=${!!process.env.TELEGRAM_WEB_PROXY}`);
  try { await ensureSeededChannels(); } catch (e) { console.error('[vizebot] seed error:', e.message); }
});

if (cron.validate(INTERVAL)) {
  cron.schedule(INTERVAL, () => {
    runCycle().catch(err => console.error('[vizebot] cycle error:', err));
  });
  console.log(`[vizebot] cron registered: ${INTERVAL}`);
} else {
  console.error(`[vizebot] invalid CHECK_INTERVAL_CRON: ${INTERVAL}`);
}
