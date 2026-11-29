"use client";

import Link from "next/link";
import { CloudSun, MapPin } from "lucide-react";

export interface TodayWeatherSummary {
  locationName: string;
  currentTempC: number | null;
  feelsLikeC: number | null;
  tempMinC: number | null;
  tempMaxC: number | null;
  summaryLine: string | null;
  adviceLine: string | null;
  usAqi: number | null;
  aqiCategory: string | null;
}

export function WeatherTodayCard({
  weather,
}: {
  weather?: TodayWeatherSummary | null;
}) {
  if (!weather) {
    return (
      <div className="rounded-xl border border-border bg-card p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="rounded-lg bg-primary/10 p-2 text-primary shrink-0">
            <CloudSun className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h3 className="section-label">Weather</h3>
            <p className="text-xs text-muted-foreground">
              Set your weather city in Settings to see today&apos;s forecast.
            </p>
          </div>
        </div>
        <Link
          href="/settings"
          prefetch={false}
          className="min-h-[44px] inline-flex items-center text-xs font-medium text-primary hover:underline shrink-0"
        >
          Set city
        </Link>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-card p-4 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <CloudSun className="h-4 w-4 text-primary shrink-0" />
          <h3 className="section-label">Weather</h3>
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground truncate">
            <MapPin className="h-3 w-3 shrink-0" />
            {weather.locationName}
          </span>
        </div>
        <Link
          href="/brief"
          prefetch={false}
          className="text-xs text-primary hover:underline min-h-[44px] inline-flex items-center shrink-0"
        >
          Details
        </Link>
      </div>

      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {weather.currentTempC != null && (
          <span className="text-xl font-semibold text-foreground tabular-nums">
            {Math.round(weather.currentTempC)}°C
          </span>
        )}
        {weather.summaryLine && (
          <span className="text-sm font-medium text-foreground">{weather.summaryLine}</span>
        )}
        {weather.tempMinC != null && weather.tempMaxC != null && (
          <span className="text-xs text-muted-foreground tabular-nums">
            {Math.round(weather.tempMinC)}° – {Math.round(weather.tempMaxC)}°C
          </span>
        )}
        {weather.usAqi != null && (
          <span className="text-xs text-muted-foreground">
            AQI {weather.usAqi}
            {weather.aqiCategory ? ` (${weather.aqiCategory})` : ""}
          </span>
        )}
      </div>

      {weather.adviceLine && (
        <p className="text-xs text-muted-foreground">{weather.adviceLine}</p>
      )}
    </div>
  );
}
