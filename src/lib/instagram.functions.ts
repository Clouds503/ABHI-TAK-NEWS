import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { INSTAGRAM_SHORTCODE_REGEX } from "@/lib/instagram-media";

const reelInput = z.object({
  shortcode: z.string().regex(INSTAGRAM_SHORTCODE_REGEX),
});

const reelMetricInput = z.object({
  reelId: z.string().uuid(),
  shortcode: z.string().optional(),
});

/**
 * Resolves the raw playable MP4 stream URL from Instagram for a reel shortcode.
 */
export const getInstagramReelMedia = createServerFn({ method: "GET" })
  .inputValidator((input) => reelInput.parse(input))
  .handler(async ({ data }) => {
    try {
      const { resolveInstagramReelMedia } = await import("@/lib/instagram-sync");
      return await resolveInstagramReelMedia(data.shortcode);
    } catch {
      return { videoUrl: null };
    }
  });

/**
 * Server function to auto-sync reels from @abhitaknews channel to the database.
 */
export const syncInstagramReelsServerFn = createServerFn({ method: "POST" }).handler(async () => {
  try {
    const { syncInstagramReelsToDatabase } = await import("@/lib/instagram-sync");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return await syncInstagramReelsToDatabase(supabaseAdmin);
  } catch (err: unknown) {
    console.error("[syncInstagramReelsServerFn] Error:", err);
    return {
      success: false,
      count: 0,
      added: 0,
      updated: 0,
      error: err instanceof Error ? err.message : "Internal server error during Instagram sync",
    };
  }
});

/**
 * Server function to fetch caption and thumbnail from Instagram embed without login.
 */
export const fetchReelInfoServerFn = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z.object({
      shortcode: z.string().min(3).max(60),
    }).parse(input)
  )
  .handler(async ({ data }) => {
    try {
      const { fetchInstagramEmbedInfo } = await import("@/lib/instagram-sync");
      return await fetchInstagramEmbedInfo(data.shortcode);
    } catch {
      return { caption: null, posterUrl: null };
    }
  });

/**
 * Server function to add/update a single reel using supabaseAdmin (bypasses client RLS).
 */
export const saveReelServerFn = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z.object({
      shortcode: z.string().min(3).max(60),
      caption: z.string().optional().nullable(),
      videoUrl: z.string().optional().nullable(),
      thumbnailUrl: z.string().optional().nullable(),
      postedAt: z.string().optional().nullable(),
      video_url: z.string().optional().nullable(),
      thumbnail_url: z.string().optional().nullable(),
      posted_at: z.string().optional().nullable(),
    }).parse(input)
  )
  .handler(async ({ data }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { fetchInstagramEmbedInfo } = await import("@/lib/instagram-sync");

      let caption = data.caption?.trim() || null;
      let thumbnailUrl = (data.thumbnailUrl || data.thumbnail_url)?.trim() || null;
      const videoUrl = (data.videoUrl || data.video_url)?.trim() || null;
      let postedAt = (data.postedAt || data.posted_at)?.trim() || null;

      const { data: existing } = await supabaseAdmin
        .from("reels")
        .select("id, posted_at, thumbnail_url, video_url")
        .eq("shortcode", data.shortcode)
        .maybeSingle();

      // Auto-fetch caption, thumbnail, and videoUrl from Instagram if not provided
      let finalVideoUrl = videoUrl || existing?.video_url;
      if (!caption || !thumbnailUrl || !finalVideoUrl) {
        try {
          const info = await fetchInstagramEmbedInfo(data.shortcode);
          if (!caption && info.caption) {
            caption = info.caption;
          }
          if (!thumbnailUrl && info.posterUrl) {
            thumbnailUrl = info.posterUrl;
          }
          if (!finalVideoUrl && info.videoUrl) {
            finalVideoUrl = info.videoUrl;
          }
        } catch {
          // non-fatal
        }
      }

      if (!thumbnailUrl && existing?.thumbnail_url) {
        thumbnailUrl = existing.thumbnail_url;
      }

      if (!postedAt) {
        postedAt = existing?.posted_at || new Date().toISOString();
      }

      const payload: Record<string, unknown> = {
        shortcode: data.shortcode,
        caption: caption ? caption.slice(0, 500) : null,
        is_active: true,
        posted_at: postedAt,
      };

      if (thumbnailUrl) {
        payload["thumbnail_url"] = thumbnailUrl;
      }

      if (finalVideoUrl) {
        payload["video_url"] = finalVideoUrl;
      }

      const { data: inserted, error } = await supabaseAdmin
        .from("reels")
        .upsert(payload, { onConflict: "shortcode" })
        .select()
        .single();

      if (error) throw error;
      return { success: true, reel: inserted };
    } catch (err: unknown) {
      console.error("[saveReelServerFn] Error:", err);
      return {
        success: false,
        error: err instanceof Error ? err.message : "Failed to save reel",
      };
    }
  });

/**
 * Server function to add multiple reels using supabaseAdmin (bypasses client RLS).
 */
export const bulkSaveReelsServerFn = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z.object({
      shortcodes: z.array(z.string().min(3).max(60)).optional(),
      items: z.array(
        z.object({
          shortcode: z.string().min(3).max(60),
          caption: z.string().optional().nullable(),
          thumbnailUrl: z.string().optional().nullable(),
          thumbnail_url: z.string().optional().nullable(),
          postedAt: z.string().optional().nullable(),
          posted_at: z.string().optional().nullable(),
          videoUrl: z.string().optional().nullable(),
          video_url: z.string().optional().nullable(),
        })
      ).optional(),
    }).parse(input)
  )
  .handler(async ({ data }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { fetchInstagramEmbedInfo } = await import("@/lib/instagram-sync");

      const itemsList =
        data.items ?? (data.shortcodes ?? []).map((code) => ({ shortcode: code }));
      const codes = itemsList.map((i) => i.shortcode);
      if (!codes.length) {
        return { success: true, count: 0 };
      }

      const { data: existingRows } = await supabaseAdmin
        .from("reels")
        .select("shortcode, posted_at, thumbnail_url, video_url")
        .in("shortcode", codes);
      const existingMap = new Map((existingRows || []).map((r) => [r.shortcode, r]));

      let added = 0;
      for (const item of itemsList) {
        const existing = existingMap.get(item.shortcode);
        let caption: string | null = item.caption?.trim() || null;
        let thumbnailUrl: string | null =
          (item.thumbnailUrl || item.thumbnail_url)?.trim() ||
          existing?.thumbnail_url ||
          null;

        let videoUrl: string | null =
          (item.videoUrl || item.video_url)?.trim() ||
          existing?.video_url ||
          null;

        if (!caption || !thumbnailUrl || !videoUrl) {
          try {
            const info = await fetchInstagramEmbedInfo(item.shortcode);
            if (!caption && info.caption) caption = info.caption;
            if (!thumbnailUrl && info.posterUrl) thumbnailUrl = info.posterUrl;
            if (!videoUrl && info.videoUrl) videoUrl = info.videoUrl;
          } catch {}
        }

        const postedAt =
          (item.postedAt || item.posted_at)?.trim() ||
          existing?.posted_at ||
          new Date().toISOString();

        const payload: Record<string, unknown> = {
          shortcode: item.shortcode,
          caption: caption ? caption.slice(0, 500) : null,
          is_active: true,
          posted_at: postedAt,
        };

        if (thumbnailUrl) {
          payload["thumbnail_url"] = thumbnailUrl;
        }

        if (videoUrl) {
          payload["video_url"] = videoUrl;
        }

        const { error } = await supabaseAdmin.from("reels").upsert(
          payload,
          { onConflict: "shortcode" },
        );
        if (!error) added++;
      }

      return { success: true, count: added };
    } catch (err: unknown) {
      console.error("[bulkSaveReelsServerFn] Error:", err);
      return {
        success: false,
        error: err instanceof Error ? err.message : "Failed to bulk save reels",
      };
    }
  });

/**
 * Server function to toggle reel active state using supabaseAdmin.
 */
export const toggleReelActiveServerFn = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z.object({
      id: z.string().uuid(),
      isActive: z.boolean(),
    }).parse(input)
  )
  .handler(async ({ data }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { error } = await supabaseAdmin
        .from("reels")
        .update({ is_active: data.isActive })
        .eq("id", data.id);

      if (error) throw error;
      return { success: true };
    } catch (err: unknown) {
      console.error("[toggleReelActiveServerFn] Error:", err);
      return {
        success: false,
        error: err instanceof Error ? err.message : "Failed to toggle reel status",
      };
    }
  });

/**
 * Server function to attach uploaded video URL to a reel using supabaseAdmin.
 */
export const attachReelVideoServerFn = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z.object({
      id: z.string().uuid(),
      videoUrl: z.string(),
    }).parse(input)
  )
  .handler(async ({ data }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { error } = await supabaseAdmin
        .from("reels")
        .update({ video_url: data.videoUrl })
        .eq("id", data.id);

      if (error) throw error;
      return { success: true };
    } catch (err: unknown) {
      console.error("[attachReelVideoServerFn] Error:", err);
      return {
        success: false,
        error: err instanceof Error ? err.message : "Failed to attach video",
      };
    }
  });

/**
 * Server function to delete a reel using supabaseAdmin.
 */
export const deleteReelServerFn = createServerFn({ method: "POST" })
  .inputValidator((input) =>
    z.object({
      id: z.string().uuid(),
    }).parse(input)
  )
  .handler(async ({ data }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { error } = await supabaseAdmin.from("reels").delete().eq("id", data.id);

      if (error) throw error;
      return { success: true };
    } catch (err: unknown) {
      console.error("[deleteReelServerFn] Error:", err);
      return {
        success: false,
        error: err instanceof Error ? err.message : "Failed to delete reel",
      };
    }
  });

/**
 * Server function to record a reel view atomic and race-condition-free.
 */
export const recordReelViewServerFn = createServerFn({ method: "POST" })
  .inputValidator((input) => reelMetricInput.parse(input))
  .handler(async ({ data }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      // 1. Try atomic RPC increment
      await supabaseAdmin.rpc("increment_reel_views", { _reel_id: data.reelId }).catch((rpcErr) => {
        console.debug("[recordReelViewServerFn] RPC note (column/function pending migration):", rpcErr);
      });

      // 2. Insert analytics event
      await supabaseAdmin.from("app_analytics_events").insert({
        event_type: "reel_view",
        entity_type: "reel",
        entity_id: data.reelId,
        platform: "web",
      });

      return { recorded: true };
    } catch (err: unknown) {
      console.warn("[recordReelViewServerFn] Recording note:", err);
      return { recorded: false };
    }
  });

/**
 * Server function to fetch combined metrics (views & likes) for a reel.
 */
export const getReelMetricsServerFn = createServerFn({ method: "GET" })
  .inputValidator((input) => reelMetricInput.parse(input))
  .handler(async ({ data }) => {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { VERIFIED_ABHITAK_REELS } = await import("@/lib/instagram-sync");

      // Initial metrics from catalog (if present)
      const catalogItem = VERIFIED_ABHITAK_REELS.find(
        (r) => r.shortcode === data.shortcode,
      );
      const baseViews = catalogItem?.initialViews ?? 0;
      const baseLikes = catalogItem?.initialLikes ?? 0;

      // In-app views from analytics events
      const { count: appViews } = await supabaseAdmin
        .from("app_analytics_events")
        .select("id", { count: "exact", head: true })
        .eq("entity_type", "reel")
        .eq("entity_id", data.reelId)
        .eq("event_type", "reel_view");

      // In-app likes from reel_likes table
      const { count: appLikes } = await supabaseAdmin
        .from("reel_likes")
        .select("id", { count: "exact", head: true })
        .eq("reel_id", data.reelId);

      return {
        views: baseViews + (appViews ?? 0),
        likes: baseLikes + (appLikes ?? 0),
      };
    } catch (err: unknown) {
      console.warn("[getReelMetricsServerFn] Error:", err);
      return { views: 0, likes: 0 };
    }
  });
