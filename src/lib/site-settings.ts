import { queryOptions, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { uploadMedia } from "./upload";

export const MIN_TICKER_SPEED = 10;
export const MAX_TICKER_SPEED = 120;
export const DEFAULT_TICKER_SPEED = 40;

export const TICKER_SPEED_PRESETS = [
  { label: "Very Fast", labelHi: "अति तेज़", seconds: 15 },
  { label: "Fast", labelHi: "तेज़", seconds: 25 },
  { label: "Normal", labelHi: "सामान्य", seconds: 40 },
  { label: "Slow", labelHi: "धीमा", seconds: 65 },
  { label: "Very Slow", labelHi: "बहुत धीमा", seconds: 95 },
] as const;

export function clampTickerSpeed(value: unknown): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_TICKER_SPEED;
  return Math.min(MAX_TICKER_SPEED, Math.max(MIN_TICKER_SPEED, Math.round(num)));
}

export function getTickerSpeedLabel(seconds: number): string {
  const clamped = clampTickerSpeed(seconds);
  if (clamped <= 18) return "Very Fast";
  if (clamped <= 32) return "Fast";
  if (clamped <= 50) return "Normal";
  if (clamped <= 80) return "Slow";
  return "Very Slow";
}

export interface SiteSettings {
  id: string;
  site_title: string;
  site_title_hi: string;
  tagline: string | null;
  tagline_hi: string | null;
  description: string | null;
  logo_url: string;
  icon_url: string;
  breaking_ticker_speed: number;
  updated_at?: string;
}

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  id: "current",
  site_title: "Abhitak",
  site_title_hi: "अभी तक",
  tagline: "Truth · Timely · Foremost",
  tagline_hi: "सच, समय पर, सबसे पहले",
  description: "Premier Digital Broadsheet & News Network",
  logo_url: "/pwa-192.png",
  icon_url: "/favicon.png",
  breaking_ticker_speed: DEFAULT_TICKER_SPEED,
};

const CACHE_KEY = "abhitak_site_settings_cache";

export function getCachedSiteSettings(): SiteSettings {
  if (typeof window === "undefined") return DEFAULT_SITE_SETTINGS;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return DEFAULT_SITE_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SITE_SETTINGS,
      ...parsed,
      breaking_ticker_speed: clampTickerSpeed(parsed?.breaking_ticker_speed),
    };
  } catch {
    return DEFAULT_SITE_SETTINGS;
  }
}

export function cacheSiteSettings(settings: SiteSettings) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function applyHeadBranding(settings: Partial<SiteSettings>) {
  if (typeof document === "undefined") return;
  try {
    if (settings.icon_url) {
      const iconUrl = settings.icon_url;
      // Update standard favicon
      let favIcon = document.querySelector<HTMLLinkElement>("link[rel~='icon']");
      if (!favIcon) {
        favIcon = document.createElement("link");
        favIcon.rel = "icon";
        document.head.appendChild(favIcon);
      }
      favIcon.href = iconUrl;

      // Update apple-touch-icon
      let appleIcon = document.querySelector<HTMLLinkElement>("link[rel='apple-touch-icon']");
      if (!appleIcon) {
        appleIcon = document.createElement("link");
        appleIcon.rel = "apple-touch-icon";
        document.head.appendChild(appleIcon);
      }
      appleIcon.href = iconUrl;
    }
  } catch {
    // Ignore DOM head errors
  }
}

interface BrandingExtraJson {
  tagline?: string;
  tagline_hi?: string;
  description?: string;
  breaking_ticker_speed?: number;
}

async function fetchBrandingAdFallback() {
  const { data: adData, error: adErr } = await supabase
    .from("advertisements")
    .select("*")
    .eq("placement", "site_branding")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (adErr || !adData) return null;

  let extra: BrandingExtraJson = {};
  if (adData.video_url) {
    try {
      extra = JSON.parse(adData.video_url) as BrandingExtraJson;
    } catch {
      // ignore parsing error
    }
  }
  return { adData, extra };
}

export async function fetchSiteSettings(): Promise<SiteSettings> {
  // 1. Try querying site_settings table first
  try {
    const { data, error } = await supabase
      .from("site_settings")
      .select("*")
      .eq("id", "current")
      .maybeSingle();

    if (!error && data) {
      const row = data as Record<string, unknown>;
      let tickerSpeed = row["breaking_ticker_speed"];
      if (tickerSpeed === undefined || tickerSpeed === null) {
        try {
          const adFallback = await fetchBrandingAdFallback();
          if (adFallback?.extra.breaking_ticker_speed !== undefined) {
            tickerSpeed = adFallback.extra.breaking_ticker_speed;
          }
        } catch {
          // ignore fallback error
        }
      }

      const merged: SiteSettings = {
        id: data.id || "current",
        site_title: data.site_title || DEFAULT_SITE_SETTINGS.site_title,
        site_title_hi: data.site_title_hi || DEFAULT_SITE_SETTINGS.site_title_hi,
        tagline: data.tagline ?? DEFAULT_SITE_SETTINGS.tagline,
        tagline_hi: data.tagline_hi ?? DEFAULT_SITE_SETTINGS.tagline_hi,
        description: data.description ?? DEFAULT_SITE_SETTINGS.description,
        logo_url: data.logo_url || DEFAULT_SITE_SETTINGS.logo_url,
        icon_url: data.icon_url || DEFAULT_SITE_SETTINGS.icon_url,
        breaking_ticker_speed: clampTickerSpeed(tickerSpeed),
        updated_at: data.updated_at,
      };
      cacheSiteSettings(merged);
      applyHeadBranding(merged);
      return merged;
    }
  } catch {
    // table might not exist yet, fall through to advertisements backup
  }

  // 2. Fallback to advertisements table with placement 'site_branding'
  try {
    const adFallback = await fetchBrandingAdFallback();
    if (adFallback) {
      const { adData, extra } = adFallback;
      const merged: SiteSettings = {
        id: "current",
        site_title: adData.title || DEFAULT_SITE_SETTINGS.site_title,
        site_title_hi: adData.advertiser || DEFAULT_SITE_SETTINGS.site_title_hi,
        tagline: extra.tagline ?? DEFAULT_SITE_SETTINGS.tagline,
        tagline_hi: extra.tagline_hi ?? DEFAULT_SITE_SETTINGS.tagline_hi,
        description: extra.description ?? DEFAULT_SITE_SETTINGS.description,
        logo_url: adData.image_url || DEFAULT_SITE_SETTINGS.logo_url,
        icon_url: adData.link_url || DEFAULT_SITE_SETTINGS.icon_url,
        breaking_ticker_speed: clampTickerSpeed(extra.breaking_ticker_speed),
        updated_at: adData.created_at,
      };
      cacheSiteSettings(merged);
      applyHeadBranding(merged);
      return merged;
    }
  } catch {
    // ignore query errors
  }

  const cached = getCachedSiteSettings();
  applyHeadBranding(cached);
  return cached;
}

export async function saveSiteSettings(updated: Partial<SiteSettings>): Promise<SiteSettings> {
  const current = await fetchSiteSettings();
  const merged: SiteSettings = {
    ...current,
    ...updated,
    id: "current",
    breaking_ticker_speed: clampTickerSpeed(
      updated.breaking_ticker_speed ?? current.breaking_ticker_speed,
    ),
    updated_at: new Date().toISOString(),
  };

  let persisted = false;
  let lastError: unknown = null;

  // 1. Try to upsert into site_settings table (with fallback without breaking_ticker_speed if unmigrated)
  try {
    const updatedAt = merged.updated_at ?? new Date().toISOString();
    const basePayload = {
      id: "current",
      site_title: merged.site_title,
      site_title_hi: merged.site_title_hi,
      tagline: merged.tagline,
      tagline_hi: merged.tagline_hi,
      description: merged.description,
      logo_url: merged.logo_url,
      icon_url: merged.icon_url,
      updated_at: updatedAt,
    };

    const { error } = await supabase.from("site_settings").upsert({
      ...basePayload,
      breaking_ticker_speed: merged.breaking_ticker_speed,
    });

    if (!error) {
      persisted = true;
    } else {
      const { error: fbError } = await supabase.from("site_settings").upsert(basePayload);
      if (!fbError) {
        persisted = true;
      } else {
        lastError = fbError;
      }
    }
  } catch (err) {
    lastError = err;
    console.warn("Failed to save to site_settings table, saving to advertisements fallback", err);
  }

  // 2. Sync to advertisements table (where placement = 'site_branding')
  try {
    const extra = JSON.stringify({
      tagline: merged.tagline,
      tagline_hi: merged.tagline_hi,
      description: merged.description,
      breaking_ticker_speed: merged.breaking_ticker_speed,
    });

    const { data: existingAds } = await supabase
      .from("advertisements")
      .select("id")
      .eq("placement", "site_branding")
      .limit(1);

    const existingId = existingAds?.[0]?.id;
    if (existingId) {
      const { error: adUpdateErr } = await supabase
        .from("advertisements")
        .update({
          title: merged.site_title,
          advertiser: merged.site_title_hi,
          image_url: merged.logo_url,
          link_url: merged.icon_url,
          video_url: extra,
          is_active: true,
        })
        .eq("id", existingId);
      if (!adUpdateErr) persisted = true;
      else if (!lastError) lastError = adUpdateErr;
    } else {
      const { error: adInsertErr } = await supabase.from("advertisements").insert({
        title: merged.site_title,
        advertiser: merged.site_title_hi,
        image_url: merged.logo_url,
        link_url: merged.icon_url,
        video_url: extra,
        placement: "site_branding",
        campaign_type: "settings",
        media_type: "image",
        is_active: true,
      });
      if (!adInsertErr) persisted = true;
      else if (!lastError) lastError = adInsertErr;
    }
  } catch (err) {
    if (!lastError) lastError = err;
    console.error("Failed to sync branding to advertisements table", err);
  }

  if (!persisted && lastError) {
    throw lastError instanceof Error ? lastError : new Error("Failed to save site settings");
  }

  cacheSiteSettings(merged);
  applyHeadBranding(merged);

  return merged;
}

export async function uploadSiteAsset(file: File, type: "logo" | "icon"): Promise<string> {
  return uploadMedia(file, `branding/${type}`);
}

export const siteSettingsQuery = queryOptions({
  queryKey: ["site-settings"],
  queryFn: fetchSiteSettings,
  staleTime: 5 * 60 * 1000,
  initialData: typeof window !== "undefined" ? getCachedSiteSettings() : DEFAULT_SITE_SETTINGS,
});

export function useSiteSettings() {
  const qc = useQueryClient();
  const query = useQuery(siteSettingsQuery);

  const mutation = useMutation({
    mutationFn: saveSiteSettings,
    onSuccess: (data) => {
      qc.setQueryData(["site-settings"], data);
      void qc.invalidateQueries({ queryKey: ["site-settings"] });
    },
  });

  const settings = query.data ?? DEFAULT_SITE_SETTINGS;

  const getTitle = (lang: string = "hi") =>
    lang === "en" ? settings.site_title : settings.site_title_hi;

  const getTagline = (lang: string = "hi") =>
    lang === "en"
      ? settings.tagline || DEFAULT_SITE_SETTINGS.tagline
      : settings.tagline_hi || DEFAULT_SITE_SETTINGS.tagline_hi;

  return {
    settings,
    isLoading: query.isLoading,
    isError: query.isError,
    updateSettings: mutation.mutateAsync,
    isUpdating: mutation.isPending,
    getTitle,
    getTagline,
  };
}
