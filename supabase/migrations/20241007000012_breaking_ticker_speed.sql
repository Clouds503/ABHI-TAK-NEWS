-- =============================================================================
-- Migration: 20241007000012_breaking_ticker_speed.sql
-- Ensures public.site_settings exists and adds breaking_ticker_speed column
-- (loop duration in seconds, 10-120, default 40). Safe & idempotent.
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.site_settings (
  id                    text        PRIMARY KEY DEFAULT 'current',
  site_title            text        NOT NULL DEFAULT 'Abhitak',
  site_title_hi         text        NOT NULL DEFAULT 'अभी तक',
  tagline               text        DEFAULT 'Truth · Timely · Foremost',
  tagline_hi            text        DEFAULT 'सच, समय पर, सबसे पहले',
  description           text        DEFAULT 'Premier Digital Broadsheet & News Network',
  logo_url              text        NOT NULL DEFAULT '/pwa-192.png',
  icon_url              text        NOT NULL DEFAULT '/favicon.png',
  breaking_ticker_speed integer     NOT NULL DEFAULT 40,
  updated_at            timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "site_settings_public_read" ON public.site_settings;
CREATE POLICY "site_settings_public_read" ON public.site_settings
  FOR SELECT USING (true);

DROP POLICY IF EXISTS "site_settings_staff_all" ON public.site_settings;
CREATE POLICY "site_settings_staff_all" ON public.site_settings
  FOR ALL USING (public.is_staff(auth.uid()))
  WITH CHECK (public.is_staff(auth.uid()));

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS breaking_ticker_speed integer NOT NULL DEFAULT 40;

ALTER TABLE public.site_settings
  DROP CONSTRAINT IF EXISTS site_settings_breaking_ticker_speed_check;

ALTER TABLE public.site_settings
  ADD CONSTRAINT site_settings_breaking_ticker_speed_check
  CHECK (breaking_ticker_speed >= 10 AND breaking_ticker_speed <= 120);

INSERT INTO public.site_settings (
  id,
  site_title,
  site_title_hi,
  tagline,
  tagline_hi,
  description,
  logo_url,
  icon_url,
  breaking_ticker_speed
)
VALUES (
  'current',
  'Abhitak',
  'अभी तक',
  'Truth · Timely · Foremost',
  'सच, समय पर, सबसे पहले',
  'Premier Digital Broadsheet & News Network',
  '/pwa-192.png',
  '/favicon.png',
  40
)
ON CONFLICT (id) DO NOTHING;
