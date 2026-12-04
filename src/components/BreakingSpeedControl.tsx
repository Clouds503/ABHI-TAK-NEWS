import { useEffect, useState } from "react";
import { Gauge, RotateCcw, Save, Flame } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import {
  DEFAULT_TICKER_SPEED,
  MAX_TICKER_SPEED,
  MIN_TICKER_SPEED,
  TICKER_SPEED_PRESETS,
  clampTickerSpeed,
  getTickerSpeedLabel,
  useSiteSettings,
} from "@/lib/site-settings";
import { cn } from "@/lib/utils";

const SAMPLE_HEADLINES = [
  "जनपद में प्रमुख मार्गों के चौड़ीकरण कार्य का निरीक्षण, जल्द शुरू होगा निर्माण",
  "Breaking News Ticker Preview — Speed reflects live home feed scroll pace",
  "स्थानीय प्रशासन ने नागरिकों के लिए हेल्पलाइन नंबर जारी किए",
];

interface BreakingSpeedControlProps {
  /** Controlled mode: current cycle duration in seconds (10-120). */
  value?: number;
  /** Controlled mode: called when the user adjusts speed. */
  onChange?: (seconds: number) => void;
  /** Optional live breaking headlines for the preview strip. */
  headlines?: string[];
  className?: string;
}

/**
 * Admin controller for the Breaking News ticker scroll speed.
 * Works standalone (with its own Save button) or controlled inside a settings form.
 */
export function BreakingSpeedControl({
  value,
  onChange,
  headlines,
  className,
}: BreakingSpeedControlProps) {
  const { settings, updateSettings, isUpdating } = useSiteSettings();
  const isControlled = value !== undefined && onChange !== undefined;

  const savedSpeed = clampTickerSpeed(settings.breaking_ticker_speed);
  const [draftSpeed, setDraftSpeed] = useState<number>(savedSpeed);

  useEffect(() => {
    if (!isControlled) {
      setDraftSpeed(savedSpeed);
    }
  }, [isControlled, savedSpeed]);

  const currentSpeed = clampTickerSpeed(isControlled ? value : draftSpeed);
  const hasUnsavedChanges = !isControlled && currentSpeed !== savedSpeed;

  const handleSpeedChange = (nextSeconds: number) => {
    const clamped = clampTickerSpeed(nextSeconds);
    if (isControlled) {
      onChange(clamped);
    } else {
      setDraftSpeed(clamped);
    }
  };

  // Map seconds (120s slowest .. 10s fastest) onto slider (left=slowest, right=fastest)
  const sliderValue = MAX_TICKER_SPEED + MIN_TICKER_SPEED - currentSpeed;

  const handleSave = async () => {
    const toastId = toast.loading("Updating breaking news ticker speed...");
    try {
      await updateSettings({ breaking_ticker_speed: currentSpeed });
      toast.success(
        `Breaking news speed updated (${getTickerSpeedLabel(currentSpeed)} · ${currentSpeed}s loop)`,
        { id: toastId },
      );
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to save ticker speed", {
        id: toastId,
      });
    }
  };

  const previewItems =
    headlines && headlines.length > 0 ? headlines : SAMPLE_HEADLINES;
  const previewLoop = [...previewItems, ...previewItems];

  return (
    <div className={cn("rounded-xl border bg-card p-5 shadow-xs", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Gauge className="h-5 w-5" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold sm:text-lg">
                Breaking News Ticker Speed (ब्रेकिंग न्यूज़ गति)
              </h2>
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                {getTickerSpeedLabel(currentSpeed)} · {currentSpeed}s
              </span>
              {hasUnsavedChanges && (
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                  Unsaved
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Adjust how fast breaking headlines scroll across the top of the home feed (10s fastest – 120s slowest).
            </p>
          </div>
        </div>

        {!isControlled && (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => handleSpeedChange(DEFAULT_TICKER_SPEED)}
              disabled={isUpdating || currentSpeed === DEFAULT_TICKER_SPEED}
              className="gap-1.5 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Default ({DEFAULT_TICKER_SPEED}s)
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleSave()}
              disabled={isUpdating || !hasUnsavedChanges}
              className="gap-1.5 bg-primary font-semibold shadow-xs"
            >
              <Save className="h-4 w-4" />
              {isUpdating ? "Saving..." : "Save Speed"}
            </Button>
          </div>
        )}
      </div>

      {/* Presets */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-muted-foreground mr-1">Presets:</span>
        {TICKER_SPEED_PRESETS.map((preset) => {
          const active = currentSpeed === preset.seconds;
          return (
            <button
              key={preset.seconds}
              type="button"
              onClick={() => handleSpeedChange(preset.seconds)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer",
                active
                  ? "border-primary bg-primary text-primary-foreground shadow-xs"
                  : "border-border bg-muted/40 text-foreground hover:border-primary/50 hover:bg-muted",
              )}
            >
              {preset.label} ({preset.seconds}s)
            </button>
          );
        })}
      </div>

      {/* Slider + Exact Seconds */}
      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-[1fr_auto] sm:items-center">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] font-medium text-muted-foreground">
            <span>← Slower ({MAX_TICKER_SPEED}s)</span>
            <span className="font-semibold text-foreground">
              {getTickerSpeedLabel(currentSpeed)} ({currentSpeed}s per loop)
            </span>
            <span>Faster ({MIN_TICKER_SPEED}s) →</span>
          </div>
          <Slider
            aria-label="Breaking news ticker speed"
            min={MIN_TICKER_SPEED}
            max={MAX_TICKER_SPEED}
            step={1}
            value={[sliderValue]}
            onValueChange={([v]) => {
              if (v !== undefined) {
                handleSpeedChange(MAX_TICKER_SPEED + MIN_TICKER_SPEED - v);
              }
            }}
            className="py-1"
          />
        </div>

        <div className="flex items-center gap-2">
          <Label
            htmlFor={isControlled ? "settings-ticker-seconds" : "admin-ticker-seconds"}
            className="text-xs font-medium text-muted-foreground whitespace-nowrap"
          >
            Loop (sec):
          </Label>
          <Input
            id={isControlled ? "settings-ticker-seconds" : "admin-ticker-seconds"}
            type="number"
            min={MIN_TICKER_SPEED}
            max={MAX_TICKER_SPEED}
            value={currentSpeed}
            onChange={(e) => {
              const raw = Number(e.target.value);
              if (Number.isFinite(raw)) {
                handleSpeedChange(raw);
              }
            }}
            className="h-9 w-20 text-center font-mono text-xs"
          />
        </div>
      </div>

      {/* Live Preview */}
      <div className="mt-5 space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span className="font-semibold uppercase tracking-wider">Live Ticker Preview</span>
          <span>Hover to pause</span>
        </div>
        <div className="flex h-10 items-stretch overflow-hidden rounded-lg border bg-ink text-ink-foreground shadow-2xs">
          <div className="relative z-10 flex shrink-0 items-center gap-1.5 bg-primary pl-3 pr-2.5 text-[11px] font-bold uppercase tracking-widest text-primary-foreground">
            <Flame className="h-3.5 w-3.5 animate-live" />
            Breaking
          </div>
          <div className="relative flex-1 overflow-hidden">
            <div
              className="animate-ticker flex h-full w-max items-center hover:[animation-play-state:paused]"
              style={{ animationDuration: `${currentSpeed}s` }}
            >
              {previewLoop.map((headline, idx) => (
                <span key={idx} className="flex items-center whitespace-nowrap px-4 text-[13px]">
                  <span className="mr-3 text-primary">◆</span>
                  {headline}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
