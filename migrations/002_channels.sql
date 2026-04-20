BEGIN;

CREATE TABLE IF NOT EXISTS vizebot_channels (
  id               SERIAL PRIMARY KEY,
  username         VARCHAR(64) UNIQUE NOT NULL,
  title            VARCHAR(128),
  last_message_id  INTEGER,
  last_scanned_at  TIMESTAMP,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMP NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vizebot_signals (
  id           SERIAL PRIMARY KEY,
  channel      VARCHAR(64) NOT NULL,
  message_id   INTEGER NOT NULL,
  country      VARCHAR(2),
  city         VARCHAR(32),
  text         TEXT,
  link         TEXT,
  message_at   TIMESTAMP,
  detected_at  TIMESTAMP NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS vizebot_signals_uniq
  ON vizebot_signals(channel, message_id, country, COALESCE(city, ''));
CREATE INDEX IF NOT EXISTS vizebot_signals_country_city_idx
  ON vizebot_signals(country, city, detected_at DESC);
CREATE INDEX IF NOT EXISTS vizebot_signals_detected_idx
  ON vizebot_signals(detected_at DESC);

ALTER TABLE vizebot_notifications
  ADD COLUMN IF NOT EXISTS signal_id INTEGER REFERENCES vizebot_signals(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS vizebot_notif_signal_idx
  ON vizebot_notifications(signal_id) WHERE signal_id IS NOT NULL;

COMMIT;
