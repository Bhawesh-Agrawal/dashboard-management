import { fetchRichWeather } from "@/features/briefs/lib/weather";
import {
  WeatherTodayCard,
  type TodayWeatherSummary,
} from "@/features/dashboard/components/weather-today-card";
import { getNow } from "@/lib/clock";

export async function WeatherTodaySection({
  latitude,
  longitude,
  locationName,
  dateOnly,
  includeAqi,
}: {
  latitude: number | null;
  longitude: number | null;
  locationName: string | null;
  dateOnly: string;
  includeAqi: boolean;
}) {
  let weatherSummary: TodayWeatherSummary | null = null;

  if (latitude != null && longitude != null) {
    const rich = await fetchRichWeather({
      latitude,
      longitude,
      dateOnly,
      locationName,
      includeAqi,
      now: getNow(),
    }).catch(() => null);

    if (rich) {
      weatherSummary = {
        locationName: rich.locationName ?? locationName ?? "Local",
        currentTempC: rich.currentTempC,
        feelsLikeC: rich.feelsLikeC,
        tempMinC: rich.tempMinC,
        tempMaxC: rich.tempMaxC,
        summaryLine: rich.summaryLine,
        adviceLine: rich.adviceLine,
        usAqi: rich.aqi?.usAqi ?? null,
        aqiCategory: rich.aqi?.category ?? null,
      };
    }
  }

  return <WeatherTodayCard weather={weatherSummary} />;
}
