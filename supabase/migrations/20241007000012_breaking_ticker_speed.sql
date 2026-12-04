-- =============================================================================
-- Migration: 20241007000012_breaking_ticker_speed.sql
-- Adds: breaking_ticker_speed column to public.site_settings (loop duration in seconds)
-- =============================================================================

ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS breaking_ticker_speed integer NOT NULL DEFAULT 40;

ALTER TABLE public.site_settings
  DROP CONSTRAINT IF EXISTS site_settings_breaking_ticker_speed_check;

ALTER TABLE public.site_settings
  ADD CONSTRAINT site_settings_breaking_ticker_speed_check
  CHECK (breaking_ticker_speed >= 10 AND breaking_ticker_speed <= 120);
