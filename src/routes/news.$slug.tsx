import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Bookmark,
  Share2,
  ArrowLeft,
  Heart,
  MessageCircle,
  Copy,
  Type,
  Megaphone,
  Send,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { articleQuery, articlesQuery, categoriesQuery } from "@/lib/queries";
import { useI18n, timeAgo } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { img, getShareImageUrl } from "@/lib/media";
import { supabase } from "@/integrations/supabase/client";
import { ArticleRow, Meta, Empty, AdSlot } from "@/components/news";
import { ArticleGalleryView } from "@/components/ArticleGalleryView";
import {
  NewsShareDialog,
  NewsShareBar,
  shareToWhatsApp,
  shareToFacebook,
  shareToTwitter,
  shareToTelegram,
  copyArticleLink,
  shareNativeDevice,
  type ShareableArticle,
} from "@/components/NewsShareDialog";
import { Button } from "@/components/ui/button";
import { cn, cleanArticleBody } from "@/lib/utils";
import { useDoubleTap } from "@/lib/useDoubleTap";
import { HeartPop } from "@/components/HeartPop";
import { hasGuestLiked, toggleGuestLike } from "@/lib/guest-likes";
import { trackArticleView, trackEngagement } from "@/lib/analytics";

export const Route = createFileRoute("/news/$slug")({
  loader: ({ context, params }) => context.queryClient.ensureQueryData(articleQuery(params.slug)),
  head: ({ loaderData, params }) => {
    if (!loaderData)
      return { meta: [{ title: "Abhitak" }, { name: "robots", content: "noindex" }] };
    const title = `${loaderData.title_hi} — Abhitak`;
    const desc = loaderData.summary_hi ?? loaderData.title_en ?? "";
    const cover =
      loaderData.cover_url ||
      (loaderData.gallery && loaderData.gallery.length > 0 ? loaderData.gallery[0]?.url : null);
    const imageUrl = getShareImageUrl(cover);
    const articleUrl = `https://abhitak.in/news/${loaderData.slug || params.slug}`;

    return {
      meta: [
        { title },
        { name: "description", content: desc },
        // Open Graph / WhatsApp / Facebook
        { property: "og:site_name", content: "Abhitak News" },
        { property: "og:type", content: "article" },
        { property: "og:title", content: title },
        { property: "og:description", content: desc },
        { property: "og:url", content: articleUrl },
        { property: "og:image", content: imageUrl },
        { property: "og:image:secure_url", content: imageUrl },
        { property: "og:image:alt", content: loaderData.title_hi || "Abhitak News" },
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "675" },
        ...(loaderData.published_at
          ? [{ property: "article:published_time", content: loaderData.published_at }]
          : []),
        ...(loaderData.author_name
          ? [{ property: "article:author", content: loaderData.author_name }]
          : []),
        // Twitter / X Card
        { name: "twitter:card", content: "summary_large_image" },
        { name: "twitter:title", content: title },
        { name: "twitter:description", content: desc },
        { name: "twitter:image", content: imageUrl },
        { name: "twitter:image:alt", content: loaderData.title_hi || "Abhitak News" },
        // JSON-LD NewsArticle structured data
        {
          "script:ld+json": {
            "@context": "https://schema.org",
            "@type": "NewsArticle",
            headline: loaderData.title_hi,
            image: [imageUrl],
            datePublished: loaderData.published_at || undefined,
            description: desc,
            author: [
              {
                "@type": "Person",
                name: loaderData.author_name || "Abhitak News",
              },
            ],
            publisher: {
              "@type": "Organization",
              name: "Abhitak News",
              logo: {
                "@type": "ImageObject",
                url: "https://abhitak.in/pwa-512.png",
              },
            },
            mainEntityOfPage: {
              "@type": "WebPage",
              "@id": articleUrl,
            },
          },
        },
      ],
    };
  },
  errorComponent: () => <Empty text="Could not load this story." />,
  notFoundComponent: () => <Empty text="Story not found." />,
  component: ArticlePage,
});

function ArticlePage() {
  const { slug } = Route.useParams();
  const { pick, t, lang } = useI18n();
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data: a } = useSuspenseQuery(articleQuery(slug));
  const { data: related } = useQuery({
    ...articlesQuery({ category: a?.category?.slug, limit: 5 }),
    enabled: !!a?.category,
  });

  const [guestLiked, setGuestLiked] = useState(() => (a?.id ? hasGuestLiked(a.id) : false));
  const [heartPop, setHeartPop] = useState<{ show: boolean; x?: number; y?: number }>({
    show: false,
  });
  const [fontSize, setFontSize] = useState<"normal" | "large">("normal");
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const { data: allCats } = useQuery(categoriesQuery);

  const activeCats = (() => {
    if (a?.categories && a.categories.length > 0) return a.categories;
    if (a?.category_ids && a.category_ids.length > 0 && allCats) {
      const matched = allCats.filter((c) => a.category_ids!.includes(c.id));
      if (matched.length > 0) return matched;
    }
    return a?.category ? [a.category] : [];
  })();

  // Track article telemetry view on mount
  useEffect(() => {
    if (a?.id) {
      setGuestLiked(hasGuestLiked(a.id));
      void trackArticleView(a.id);
    }
  }, [a?.id]);

  // Bookmark state
  const { data: saved } = useQuery({
    queryKey: ["bookmark", a?.id, user?.id],
    enabled: !!user && !!a,
    queryFn: async () =>
      (await supabase.from("bookmarks").select("id").eq("article_id", a!.id).maybeSingle()).data,
  });

  // Like count — public, shown to all visitors
  const { data: likeCount } = useQuery({
    queryKey: ["likeCount", a?.id],
    enabled: !!a,
    queryFn: async () => {
      const { count } = await supabase
        .from("article_likes")
        .select("id", { count: "exact", head: true })
        .eq("article_id", a!.id);
      return count ?? 0;
    },
    staleTime: 30_000,
  });

  // Whether current user has already liked — auth-gated
  const { data: authLiked } = useQuery({
    queryKey: ["liked", a?.id, user?.id],
    enabled: !!user && !!a,
    queryFn: async () =>
      (
        await supabase
          .from("article_likes")
          .select("id")
          .eq("article_id", a!.id)
          .eq("user_id", user!.id)
          .maybeSingle()
      ).data,
  });

  const isLiked = user ? !!authLiked : guestLiked;
  const effectiveCount = (likeCount ?? 0) + (!user && guestLiked ? 1 : 0);

  const toggleLike = async () => {
    if (!a) return;
    if (!user) {
      const nowLiked = toggleGuestLike(a.id);
      setGuestLiked(nowLiked);
      if (nowLiked) {
        toast.success(
          lang === "en"
            ? "Liked! Sign in to sync your likes."
            : "पसंद किया गया! सहेजने के लिए साइन इन करें।",
        );
        void trackEngagement("like", "article", a.id);
      }
      return;
    }
    if (authLiked) {
      await supabase.from("article_likes").delete().eq("id", authLiked.id);
    } else {
      await supabase.from("article_likes").insert({ article_id: a.id, user_id: user.id });
      void trackEngagement("like", "article", a.id);
    }
    qc.invalidateQueries({ queryKey: ["liked"] });
    qc.invalidateQueries({ queryKey: ["likeCount"] });
  };

  const handleDoubleTap = (
    _e: React.MouseEvent | React.TouchEvent,
    point: { x: number; y: number },
  ) => {
    setHeartPop({ show: true, x: point.x, y: point.y });
    if (!isLiked) {
      void toggleLike();
    }
    if (a?.id) {
      void trackEngagement("double_tap", "article", a.id);
    }
  };

  const doubleTapGesture = useDoubleTap(handleDoubleTap, { latency: 300 });

  if (!a) return <Empty text={t("noContent")} />;

  const getShareUrl = () => {
    if (typeof window !== "undefined") {
      const origin = window.location.origin;
      if (
        !origin ||
        origin.includes("localhost") ||
        origin.includes("capacitor://") ||
        origin.includes("127.0.0.1")
      ) {
        return `https://abhitak.in/news/${a.slug}`;
      }
      return `${origin}/news/${a.slug}`;
    }
    return `https://abhitak.in/news/${a.slug}`;
  };

  const shareableArticle: ShareableArticle = {
    id: a?.id,
    title: pick(a?.title_hi, a?.title_en) || "Abhitak News",
    summary: pick(a?.summary_hi, a?.summary_en),
    slug: a?.slug || slug,
    coverUrl: a?.cover_url || (a?.gallery?.[0] as any)?.url,
    url: getShareUrl(),
  };

  const share = async () => {
    setShareDialogOpen(true);
  };

  const toggleSave = async () => {
    if (!user) {
      toast(t("signIn"), { description: "Sign in to save stories" });
      return;
    }
    if (saved) await supabase.from("bookmarks").delete().eq("id", saved.id);
    else {
      await supabase.from("bookmarks").insert({ article_id: a.id, user_id: user.id });
      void trackEngagement("bookmark", "article", a.id);
    }
    qc.invalidateQueries({ queryKey: ["bookmark"] });
  };

  const body = cleanArticleBody(pick(a.body_hi, a.body_en));
  const otherRelated = related?.filter((r) => r.id !== a.id) ?? [];

  return (
    <article className="relative">
      <HeartPop
        show={heartPop.show}
        x={heartPop.x}
        y={heartPop.y}
        onAnimationEnd={() => setHeartPop({ show: false })}
      />

      {/* ======================================================== */}
      {/* MOBILE READING VIEW (lg:hidden) - STRICT 100% INVARIANCE */}
      {/* ======================================================== */}
      <div className="lg:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <Button
            asChild
            variant="outline"
            size="icon"
            className="h-11 w-11 rounded-full"
            aria-label="Back"
          >
            <Link to="/">
              <ArrowLeft className="h-5 w-5" />
            </Link>
          </Button>

          {/* Action bar: Like + Bookmark + Share */}
          <div className="flex rounded-full border bg-card p-1 shadow-sm">
            {/* Like button */}
            <Button
              onClick={toggleLike}
              variant="ghost"
              size="icon"
              className={cn(
                "flex h-9 items-center gap-1 rounded-full px-2.5",
                isLiked
                  ? "text-rose-500 hover:text-rose-500"
                  : "text-muted-foreground hover:text-foreground",
              )}
              aria-label="Like"
            >
              <Heart
                className="h-[18px] w-[18px]"
                fill={isLiked ? "currentColor" : "none"}
                strokeWidth={isLiked ? 0 : 1.8}
              />
              {effectiveCount > 0 && (
                <span className="text-xs font-semibold leading-none tabular-nums">
                  {effectiveCount}
                </span>
              )}
            </Button>

            {/* Bookmark button */}
            <Button
              onClick={toggleSave}
              variant="ghost"
              size="icon"
              className={cn("h-9 w-9 rounded-full", saved && "text-primary")}
              aria-label={t("save")}
            >
              <Bookmark className="h-5 w-5" fill={saved ? "currentColor" : "none"} />
            </Button>

            {/* Share button */}
            <Button
              onClick={() => setShareDialogOpen(true)}
              variant="ghost"
              size="icon"
              className="h-9 w-9 rounded-full"
              aria-label={t("share")}
            >
              <Share2 className="h-5 w-5" />
            </Button>
          </div>
        </div>

        <div className="px-4">
          <Meta a={a} />
          {activeCats.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {activeCats.map((cat) => (
                <Link
                  key={cat.slug}
                  to="/news"
                  search={{ category: cat.slug }}
                  className="rounded-full bg-primary/10 hover:bg-primary/20 text-primary px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider transition-colors"
                >
                  {pick(cat.name_hi, cat.name_en)}
                </Link>
              ))}
            </div>
          )}
          <h1 className="mt-3 text-[28px] font-bold leading-[1.25]">
            {pick(a.title_hi, a.title_en)}
          </h1>
          {pick(a.summary_hi, a.summary_en) && (
            <p className="mt-3 text-[17px] leading-relaxed text-muted-foreground">
              {pick(a.summary_hi, a.summary_en)}
            </p>
          )}
          <div className="mt-4 flex items-center gap-2 border-y py-3 text-[13px]">
            <span className="h-6 w-1 bg-primary" />
            <span className="font-semibold">{a.author_name}</span>
            <span className="text-muted-foreground">
              ·{" "}
              {a.published_at &&
                new Date(a.published_at).toLocaleString("en-IN", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
            </span>
          </div>
        </div>

        {a.cover_url && (
          <div
            {...doubleTapGesture}
            className="relative mt-4 aspect-[16/9] w-full cursor-pointer select-none overflow-hidden bg-muted"
          >
            <img
              src={img(a.cover_url) ?? "/pwa-512.png"}
              alt=""
              width={1200}
              height={675}
              decoding="async"
              onError={(e) => {
                e.currentTarget.src = "/pwa-512.png";
                e.currentTarget.classList.add("object-contain");
              }}
              className="h-full w-full object-cover"
            />
          </div>
        )}

        {/* Embedded Story Video Player (Mobile) */}
        {a.video_url && (
          <div className="mt-4 px-4">
            <div className="overflow-hidden rounded-xl border border-border/80 bg-black shadow-sm">
              <video
                src={a.video_url}
                controls
                playsInline
                preload="metadata"
                className="aspect-video w-full"
              />
            </div>
          </div>
        )}

        <div
          {...doubleTapGesture}
          className="space-y-4 px-4 py-6 text-[18px] leading-[1.8] prose article-body max-w-none dark:prose-invert cursor-pointer select-text"
          dangerouslySetInnerHTML={{ __html: body }}
        />

        {/* Multi-image photo gallery with captions */}
        {a.gallery && (a.gallery as any[]).length > 0 && (
          <div className="px-4">
            <ArticleGalleryView items={a.gallery as any} variant="mobile" />
          </div>
        )}

        {/* Mobile Story Share Options */}
        <NewsShareBar article={shareableArticle} className="my-6 mx-4" />

        {/* Mobile Article Inline Ad / Promotion */}
        <AdSlot placement="article_inline" device="mobile" />

        {otherRelated.length > 0 && (
          <div className="border-t pt-4">
            <h2 className="px-4 text-lg font-bold">{t("related")}</h2>
            {otherRelated.map((r) => (
              <ArticleRow key={r.id} a={r} />
            ))}
          </div>
        )}
      </div>

      {/* ======================================================== */}
      {/* DESKTOP READING VIEW (hidden lg:block) - 12-COL EDITORIAL */}
      {/* ======================================================== */}
      <div className="hidden lg:block max-w-7xl mx-auto px-6 py-8">
        {/* Top Breadcrumbs */}
        <div className="flex items-center gap-2 text-xs text-muted-foreground mb-6">
          <Link to="/" className="hover:text-primary transition-colors">
            {t("home")}
          </Link>
          <span>/</span>
          {activeCats.length > 0 ? (
            <>
              <div className="inline-flex items-center gap-1 flex-wrap">
                {activeCats.map((cat, idx) => (
                  <span key={cat.slug} className="inline-flex items-center gap-1">
                    <Link
                      to="/news"
                      search={{ category: cat.slug }}
                      className="hover:text-primary transition-colors"
                    >
                      {pick(cat.name_hi, cat.name_en)}
                    </Link>
                    {idx < activeCats.length - 1 && <span className="opacity-40">,</span>}
                  </span>
                ))}
              </div>
              <span>/</span>
            </>
          ) : a.category ? (
            <>
              <Link
                to="/news"
                search={{ category: a.category.slug }}
                className="hover:text-primary transition-colors"
              >
                {pick(a.category.name_hi, a.category.name_en)}
              </Link>
              <span>/</span>
            </>
          ) : null}
          {a.town && (
            <>
              <Link
                to="/town/$slug"
                params={{ slug: a.town.slug }}
                className="hover:text-primary transition-colors"
              >
                {pick(a.town.name_hi, a.town.name_en)}
              </Link>
              <span>/</span>
            </>
          )}
          <span className="text-foreground font-medium truncate max-w-xs">
            {pick(a.title_hi, a.title_en)}
          </span>
        </div>

        {/* 12-Column Grid: 1-col Share Rail + 7-col Story Body + 4-col Sidebar */}
        <div className="grid grid-cols-12 gap-10 items-start">
          {/* Col 1 (1/12 col): Sticky Share Rail */}
          <div className="col-span-1 sticky top-24 self-start flex flex-col items-center gap-4 py-2 border-r pr-4">
            {/* Like Button with Count */}
            <button
              type="button"
              onClick={toggleLike}
              aria-label="Like"
              className="flex flex-col items-center gap-1 group"
            >
              <div
                className={cn(
                  "h-11 w-11 rounded-full grid place-items-center border transition-all",
                  isLiked
                    ? "bg-rose-50 border-rose-200 text-rose-500 shadow-xs dark:bg-rose-950/40 dark:border-rose-800"
                    : "bg-card border-border text-muted-foreground group-hover:text-foreground group-hover:border-primary/50",
                )}
              >
                <Heart
                  className="h-5 w-5"
                  fill={isLiked ? "currentColor" : "none"}
                  strokeWidth={isLiked ? 0 : 2}
                />
              </div>
              <span className="text-[11px] font-bold text-muted-foreground tabular-nums">
                {effectiveCount}
              </span>
            </button>

            {/* Bookmark Button */}
            <button
              type="button"
              onClick={toggleSave}
              aria-label="Bookmark"
              className="flex flex-col items-center gap-1 group"
            >
              <div
                className={cn(
                  "h-11 w-11 rounded-full grid place-items-center border transition-all",
                  saved
                    ? "bg-primary/10 border-primary text-primary shadow-xs"
                    : "bg-card border-border text-muted-foreground group-hover:text-foreground group-hover:border-primary/50",
                )}
              >
                <Bookmark className="h-5 w-5" fill={saved ? "currentColor" : "none"} />
              </div>
            </button>

            {/* WhatsApp Share Button */}
            <button
              type="button"
              onClick={() => shareToWhatsApp(shareableArticle)}
              aria-label="Share on WhatsApp"
              title="Share on WhatsApp"
              className="flex flex-col items-center gap-1 group cursor-pointer"
            >
              <div className="h-11 w-11 rounded-full grid place-items-center border border-emerald-200 bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:border-emerald-800 hover:scale-105 transition-transform shadow-xs">
                <MessageCircle className="h-5 w-5" />
              </div>
            </button>

            {/* Facebook Share Button */}
            <button
              type="button"
              onClick={() => shareToFacebook(shareableArticle)}
              aria-label="Share on Facebook"
              title="Share on Facebook"
              className="flex flex-col items-center gap-1 group cursor-pointer"
            >
              <div className="h-11 w-11 rounded-full grid place-items-center border border-blue-200 bg-blue-50 text-[#1877F2] dark:bg-blue-950/40 dark:border-blue-800 hover:scale-105 transition-transform shadow-xs">
                <span className="font-sans font-bold text-sm">f</span>
              </div>
            </button>

            {/* Twitter / X Share Button */}
            <button
              type="button"
              onClick={() => shareToTwitter(shareableArticle)}
              aria-label="Share on X"
              title="Share on X"
              className="flex flex-col items-center gap-1 group cursor-pointer"
            >
              <div className="h-11 w-11 rounded-full grid place-items-center border border-border bg-card text-foreground hover:border-primary transition-colors shadow-xs">
                <span className="font-serif font-black text-sm">𝕏</span>
              </div>
            </button>

            {/* Telegram Share Button */}
            <button
              type="button"
              onClick={() => shareToTelegram(shareableArticle)}
              aria-label="Share on Telegram"
              title="Share on Telegram"
              className="flex flex-col items-center gap-1 group cursor-pointer"
            >
              <div className="h-11 w-11 rounded-full grid place-items-center border border-sky-200 bg-sky-50 text-[#229ED9] dark:bg-sky-950/40 dark:border-sky-800 hover:scale-105 transition-transform shadow-xs">
                <Send className="h-4 w-4 fill-current -rotate-12 translate-x-0.5" />
              </div>
            </button>

            {/* Copy Link Button */}
            <button
              type="button"
              onClick={() => copyArticleLink(shareableArticle, lang ?? "hi")}
              aria-label="Copy link"
              title="Copy link"
              className="flex flex-col items-center gap-1 group cursor-pointer"
            >
              <div className="h-11 w-11 rounded-full grid place-items-center border border-border bg-card text-muted-foreground hover:text-foreground hover:border-primary transition-colors shadow-xs">
                <Copy className="h-4 w-4" />
              </div>
            </button>

            {/* More Share Options Dialog Button */}
            <button
              type="button"
              onClick={() => setShareDialogOpen(true)}
              aria-label="More share options"
              title="More share options"
              className="flex flex-col items-center gap-1 group cursor-pointer"
            >
              <div className="h-11 w-11 rounded-full grid place-items-center border border-primary/30 bg-primary/5 text-primary hover:bg-primary/15 transition-colors shadow-xs">
                <Share2 className="h-4 w-4" />
              </div>
            </button>

            <span className="h-px w-6 bg-border my-1" />

            {/* Text Resize Button */}
            <button
              type="button"
              onClick={() => setFontSize((s) => (s === "normal" ? "large" : "normal"))}
              aria-label="Toggle text size"
              title="अक्षर का आकार बदलें"
              className={cn(
                "h-10 w-10 rounded-full grid place-items-center border text-xs font-bold transition-colors",
                fontSize === "large"
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card border-border text-muted-foreground hover:text-foreground",
              )}
            >
              <Type className="h-4 w-4" />
            </button>
          </div>

          {/* Col 2 (7/12 cols): Main Editorial Reading Body */}
          <div className="col-span-7 space-y-6">
            <div>
              <Meta a={a} />
              <h1 className="mt-3 font-serif text-3xl xl:text-4xl font-black leading-[1.25] text-foreground">
                {pick(a.title_hi, a.title_en)}
              </h1>
              {pick(a.summary_hi, a.summary_en) && (
                <p className="mt-3 text-lg leading-relaxed text-muted-foreground font-medium">
                  {pick(a.summary_hi, a.summary_en)}
                </p>
              )}
              <div className="mt-5 flex items-center justify-between border-y py-3.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className="h-6 w-1 rounded-full bg-primary" />
                  <span className="font-bold text-foreground">
                    {a.author_name || (lang === "en" ? "Bureau Reporter" : "ब्यूरो संवाददाता")}
                  </span>
                  <span className="text-muted-foreground">· {lang === "en" ? "Bureau" : "ब्यूरो"}</span>
                </div>
                <div className="text-muted-foreground font-medium">
                  {a.published_at &&
                    new Date(a.published_at).toLocaleString(lang === "en" ? "en-IN" : "hi-IN", {
                      dateStyle: "long",
                      timeStyle: "short",
                    })}
                </div>
              </div>
            </div>

            {/* High-res Lead Cover Image */}
            {a.cover_url && (
              <div
                {...doubleTapGesture}
                className="relative aspect-[16/9] w-full overflow-hidden rounded-2xl bg-muted shadow-sm select-none cursor-pointer"
              >
                <img
                  src={img(a.cover_url) ?? "/pwa-512.png"}
                  alt=""
                  width={1200}
                  height={675}
                  fetchPriority="high"
                  className="h-full w-full object-cover"
                />
              </div>
            )}

            {/* Embedded Story Video Player (Desktop) */}
            {a.video_url && (
              <div className="overflow-hidden rounded-2xl border border-border/80 bg-black shadow-sm">
                <video
                  src={a.video_url}
                  controls
                  playsInline
                  preload="metadata"
                  className="aspect-video w-full"
                />
              </div>
            )}

            {/* Editorial Prose Body */}
            <div
              {...doubleTapGesture}
              className={cn(
                "py-4 leading-[1.85] font-normal prose article-body dark:prose-invert max-w-none select-text",
                fontSize === "large" ? "text-[21px] leading-[1.95]" : "text-[19px] leading-[1.85]",
              )}
              dangerouslySetInnerHTML={{ __html: body }}
            />

            {/* Editorial Multi-image Photo Gallery with Captions */}
            {a.gallery && (a.gallery as any[]).length > 0 && (
              <ArticleGalleryView items={a.gallery as any} variant="desktop" />
            )}

            {/* Desktop Story Share Options */}
            <NewsShareBar article={shareableArticle} className="my-6" />

            {/* Desktop Article Inline Ad / Promotion */}
            <div className="pt-4">
              <AdSlot placement="article_inline" device="desktop" />
            </div>
          </div>

          {/* Col 3 (4/12 cols): Sticky Editorial Sidebar */}
          <aside className="col-span-4 sticky top-24 self-start space-y-6 pl-4 border-l">
            {/* Trending / In Category Stories */}
            {otherRelated.length > 0 && (
              <div className="rounded-2xl border bg-card p-5 shadow-xs">
                <div className="flex items-center justify-between pb-3 border-b mb-3">
                  <h3 className="font-serif text-base font-bold text-foreground flex items-center gap-2">
                    <span className="h-4 w-1 bg-primary rounded-full" />
                    {lang === "en" ? "Related in District" : "जनपद की संबंधित ख़बरें"}
                  </h3>
                </div>
                <div className="divide-y divide-border/60">
                  {otherRelated.slice(0, 4).map((r) => (
                    <Link
                      key={r.id}
                      to="/news/$slug"
                      params={{ slug: r.slug }}
                      className="group flex gap-3 py-3 first:pt-1 last:pb-1"
                    >
                      <div className="relative h-16 w-16 shrink-0 rounded-lg overflow-hidden bg-muted">
                        <img
                          src={img(r.cover_url) ?? "/pwa-192.png"}
                          alt=""
                          width={64}
                          height={64}
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="text-xs font-bold leading-snug line-clamp-2 text-foreground group-hover:text-primary transition-colors">
                          {pick(r.title_hi, r.title_en)}
                        </h4>
                        <div
                          suppressHydrationWarning
                          className="mt-1 text-[11px] text-muted-foreground"
                        >
                          {timeAgo(r.published_at, lang)}
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {/* Jan Ki Awaaz Spotlight Box */}
            <div className="rounded-2xl border border-primary/20 bg-primary/5 p-5 shadow-xs space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-primary">
                <Megaphone className="h-4 w-4" />
                <span>{t("jka")}</span>
              </div>
              <h4 className="font-serif text-base font-bold text-foreground">
                {lang === "en"
                  ? "Facing a civic issue in your area?"
                  : "क्या आपके गांव या कस्बे में कोई समस्या है?"}
              </h4>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {lang === "en"
                  ? "Report broken roads, electricity, water or hospital issues directly to local authorities through Abhitak."
                  : "टूटी सड़कें, बिजली संकट, जलभराव या स्वास्थ्य संबंधी समस्याओं की सीधी शिकायत दर्ज करें।"}
              </p>
              <Button asChild size="sm" className="w-full rounded-full text-xs font-bold shadow-xs">
                <Link to="/report">{t("reportIssue")}</Link>
              </Button>
            </div>

            {/* Sidebar Ads */}
            <AdSlot placement="sidebar_ad" device="desktop" />
            <AdSlot placement="home_inline" device="desktop" />
          </aside>
        </div>

        {/* Below 12-Column Grid: 4-Column Related Stories */}
        {otherRelated.length > 0 && (
          <div className="mt-14 pt-10 border-t">
            <div className="flex items-center justify-between mb-6">
              <h2 className="font-serif text-2xl font-bold text-foreground flex items-center gap-2">
                <span className="h-5 w-1.5 rounded-full bg-primary" />
                {t("related")}
              </h2>
              <Link to="/news" className="text-sm font-semibold text-primary hover:underline">
                {t("seeAll")} →
              </Link>
            </div>
            <div className="grid grid-cols-4 gap-6">
              {otherRelated.slice(0, 4).map((r) => (
                <Link
                  key={r.id}
                  to="/news/$slug"
                  params={{ slug: r.slug }}
                  className="group flex flex-col rounded-xl border bg-card overflow-hidden shadow-xs hover:shadow-md hover:border-primary/50 transition-all"
                >
                  <div className="relative aspect-[16/9] w-full overflow-hidden bg-muted">
                    <img
                      src={img(r.cover_url) ?? "/pwa-512.png"}
                      alt=""
                      width={400}
                      height={225}
                      className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                  <div className="p-4 flex flex-col flex-1">
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground mb-1.5">
                      {r.town && (
                        <span className="font-semibold text-primary">
                          {pick(r.town.name_hi, r.town.name_en)}
                        </span>
                      )}
                      <span suppressHydrationWarning>· {timeAgo(r.published_at, lang)}</span>
                    </div>
                    <h3 className="font-serif text-sm font-bold leading-snug line-clamp-2 text-foreground group-hover:text-primary transition-colors">
                      {pick(r.title_hi, r.title_en)}
                    </h3>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>

      <NewsShareDialog
        open={shareDialogOpen}
        onOpenChange={setShareDialogOpen}
        article={shareableArticle}
      />
    </article>
  );
}
