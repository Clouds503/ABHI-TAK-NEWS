import { createFileRoute } from "@tanstack/react-router";
import { INSTAGRAM_SHORTCODE_REGEX } from "@/lib/instagram-media";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export const Route = createFileRoute("/api/public/reel-media")({
  server: {
    handlers: {
      OPTIONS: async () => {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      },

      GET: async ({ request }: { request: Request }) => {
        const url = new URL(request.url);
        const shortcode = url.searchParams.get("shortcode")?.trim() ?? "";
        if (!INSTAGRAM_SHORTCODE_REGEX.test(shortcode)) {
          return Response.json(
            { videoUrl: null, error: "Invalid shortcode" },
            { status: 400, headers: CORS_HEADERS },
          );
        }

        try {
          const { resolveInstagramReelMedia } = await import("@/lib/instagram-sync");
          const result = await resolveInstagramReelMedia(shortcode);
          return Response.json(result, { headers: CORS_HEADERS });
        } catch {
          return Response.json({ videoUrl: null }, { status: 200, headers: CORS_HEADERS });
        }
      },
    },
  },
});
