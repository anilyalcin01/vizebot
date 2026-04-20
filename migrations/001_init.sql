BEGIN;

-- Takip kayıtları: kullanıcı hangi ülke+şehir+vize tipi için bildirim istiyor
CREATE TABLE IF NOT EXISTS vizebot_watches (
  id                SERIAL PRIMARY KEY,
  telegram_chat_id  BIGINT NOT NULL,
  country           VARCHAR(2) NOT NULL,   -- DE, IT, FR, NL, ES
  city              VARCHAR(32) NOT NULL,  -- istanbul, ankara, izmir, antalya, bursa, gaziantep
  visa_type         VARCHAR(16) NOT NULL DEFAULT 'schengen',  -- schengen | national
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMP NOT NULL DEFAULT now(),
  last_notified_at  TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS vizebot_watches_uniq
  ON vizebot_watches(telegram_chat_id, country, city, visa_type) WHERE is_active;
CREATE INDEX IF NOT EXISTS vizebot_watches_chat_idx ON vizebot_watches(telegram_chat_id);
CREATE INDEX IF NOT EXISTS vizebot_watches_active_idx ON vizebot_watches(is_active) WHERE is_active;

-- Her tarama kaydı: watch ile birlikte sonucun snapshot'ı
CREATE TABLE IF NOT EXISTS vizebot_checks (
  id              SERIAL PRIMARY KEY,
  watch_id        INTEGER NOT NULL REFERENCES vizebot_watches(id) ON DELETE CASCADE,
  status          VARCHAR(16) NOT NULL,    -- available | unavailable | error
  slots_found    INTEGER NOT NULL DEFAULT 0,
  earliest_date   DATE,
  raw_response    TEXT,
  error_message   TEXT,
  checked_at      TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vizebot_checks_watch_idx ON vizebot_checks(watch_id, checked_at DESC);
CREATE INDEX IF NOT EXISTS vizebot_checks_available_idx ON vizebot_checks(status, checked_at DESC) WHERE status = 'available';

-- Gönderilen bildirim log'u (dedup için)
CREATE TABLE IF NOT EXISTS vizebot_notifications (
  id              SERIAL PRIMARY KEY,
  watch_id        INTEGER NOT NULL REFERENCES vizebot_watches(id) ON DELETE CASCADE,
  check_id        INTEGER REFERENCES vizebot_checks(id) ON DELETE SET NULL,
  message         TEXT NOT NULL,
  sent_at         TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vizebot_notifications_watch_idx ON vizebot_notifications(watch_id, sent_at DESC);

COMMIT;
