import { getAllCourses } from "@/features/settings/lib/queries";
import { PageHeader } from "@/components/shared/page-header";
import { GradingTableEditor } from "@/features/settings/components/grading-table-editor";
import { AttendanceTableEditor } from "@/features/settings/components/attendance-table-editor";
import { AIProviderSettings } from "@/features/settings/components/ai-provider-settings";
import { GoogleCalendarSettings } from "@/features/settings/components/google-calendar-settings";
import { WidgetAccessSettings } from "@/features/settings/components/widget-access-settings";
import { NotificationSettings } from "@/features/notifications/components/notification-settings";
import { NotificationTypeToggles } from "@/features/notifications/components/notification-type-toggles";
import { NotificationWeeklyStats } from "@/features/notifications/components/notification-weekly-stats";
import { ThemeCustomizer } from "@/features/settings/components/theme-customizer";
import { TimezoneSettings } from "@/features/settings/components/timezone-settings";
import { getDashboardLayout } from "@/features/dashboard/lib/actions";
import { getUserTimezone } from "@/lib/timezone-server";
export const revalidate = 0;

import {
  getNotificationPreferences,
  getWeatherLocationAction,
  getBriefScheduleSettingsAction,
  getNotificationWeeklyStats,
} from "@/features/notifications/lib/actions";
import { getAiSettingsAction } from "@/features/assistant/lib/conversation-actions";
import { getTicketAiConsentAction } from "@/features/tickets/lib/consent-actions";
import { getGoogleCalendarAccountsAction } from "@/features/calendar/lib/google-actions";
import { getWidgetTokenStatus } from "@/features/widget/lib/actions";
import { LocationSettings } from "@/features/notifications/components/location-settings";
import { BriefScheduleSettings } from "@/features/notifications/components/brief-schedule-settings";

export default async function SettingsPage() {
  let courses: Awaited<ReturnType<typeof getAllCourses>> = [];
  let notificationPreferences: Awaited<ReturnType<typeof getNotificationPreferences>> = [];
  let dashboardLayout: Awaited<ReturnType<typeof getDashboardLayout>> = {
    widgetOrder: [],
    hiddenWidgets: [],
    accentColor: null,
    themeMode: "light",
  };

  let userTimezone = "Asia/Kathmandu";

  let weatherLocation: Awaited<ReturnType<typeof getWeatherLocationAction>> = {
    name: null,
    latitude: null,
    longitude: null,
  };

  let briefSchedule: Awaited<ReturnType<typeof getBriefScheduleSettingsAction>> = {
    morningEnabled: true,
    morningTime: "07:00",
    middayEnabled: false,
    middayTime: "13:00",
    eveningEnabled: true,
    eveningTime: "20:30",
    classReminderMinutes: 10,
    eventReminderMinutes: 15,
    quietHoursStart: "22:00",
    quietHoursEnd: "06:30",
    aiHeadline: true,
    includeAqi: true,
    cardOrder: [
      "nextUp",
      "weather",
      "timeline",
      "deadlines",
      "travel",
      "study",
      "focus",
      "notes",
      "nudges",
      "quickActions",
    ],
    enabledCards: [
      "nextUp",
      "weather",
      "timeline",
      "deadlines",
      "travel",
      "study",
      "focus",
      "notes",
      "nudges",
      "quickActions",
    ],
  };

  let aiInitialData: {
    assistantEnabled: boolean;
    assistantDsaAccess: boolean;
    aiDailyTokenCap: number;
    requestsToday: number;
    tokensToday: number;
    ticketAiEnabled: boolean;
  } = {
    assistantEnabled: true,
    assistantDsaAccess: false,
    aiDailyTokenCap: 200000,
    requestsToday: 0,
    tokensToday: 0,
    ticketAiEnabled: false,
  };
  let googleAccounts: Awaited<
    ReturnType<typeof getGoogleCalendarAccountsAction>
  >["accounts"] = [];
  let widgetTokenStatus: Awaited<ReturnType<typeof getWidgetTokenStatus>> = {
    exists: false,
    lastUsedAt: null,
  };
  let weeklyStats: Awaited<ReturnType<typeof getNotificationWeeklyStats>> = [];

  try {
    const [
      coursesRes,
      prefsRes,
      layoutRes,
      tzRes,
      weatherRes,
      briefRes,
      aiSettingsRes,
      ticketConsentRes,
      gcalRes,
      widgetRes,
      statsRes,
    ] = await Promise.all([
      getAllCourses().catch(() => []),
      getNotificationPreferences().catch(() => []),
      getDashboardLayout().catch(() => ({
        widgetOrder: [],
        hiddenWidgets: [],
        accentColor: null,
        themeMode: "light",
      })),
      getUserTimezone().catch(() => "Asia/Kathmandu"),
      getWeatherLocationAction().catch(() => ({ name: null, latitude: null, longitude: null })),
      getBriefScheduleSettingsAction().catch(() => briefSchedule),
      getAiSettingsAction().catch(() => null),
      getTicketAiConsentAction().catch(() => ({ ticketAiConsentAt: null, ticketAiEnabled: false })),
      getGoogleCalendarAccountsAction().catch(() => ({ accounts: [] })),
      getWidgetTokenStatus().catch(() => ({ exists: false, lastUsedAt: null })),
      getNotificationWeeklyStats().catch(() => []),
    ]);
    courses = coursesRes;
    notificationPreferences = prefsRes;
    dashboardLayout = layoutRes;
    userTimezone = tzRes;
    weatherLocation = weatherRes;
    briefSchedule = briefRes;
    if (aiSettingsRes) {
      aiInitialData = {
        assistantEnabled: aiSettingsRes.prefs.assistantEnabled,
        assistantDsaAccess: aiSettingsRes.prefs.assistantDsaAccess,
        aiDailyTokenCap: aiSettingsRes.prefs.aiDailyTokenCap,
        requestsToday: aiSettingsRes.usage.requestsToday,
        tokensToday: aiSettingsRes.usage.tokensToday,
        ticketAiEnabled: ticketConsentRes.ticketAiEnabled,
      };
    } else {
      aiInitialData.ticketAiEnabled = ticketConsentRes.ticketAiEnabled;
    }
    googleAccounts = gcalRes.accounts;
    widgetTokenStatus = widgetRes;
    weeklyStats = statsRes;
  } catch {
    // All fallbacks are already set above
  }

  return (
    <div>
      <PageHeader
        title="Settings"
        subtitle="Configure grading, attendance, integrations, and preferences"
      />

      <div className="space-y-10">
        {/* Appearance */}
        <section>
          <h2 className="page-heading text-lg mb-6">Appearance</h2>
          <ThemeCustomizer
            initialAccentColor={dashboardLayout.accentColor}
            initialThemeMode={dashboardLayout.themeMode}
          />
        </section>

        {/* Timezone */}
        <section className="border-t border-border pt-10">
          <h2 className="page-heading text-lg mb-6">Timezone</h2>
          <TimezoneSettings initialTimezone={userTimezone} />
        </section>

        {/* Grading & Attendance */}
        <section className="border-t border-border pt-10">
          <GradingTableEditor courses={courses} />
        </section>

        <section>
          <AttendanceTableEditor courses={courses} />
        </section>

        {/* Integrations */}
        <section className="border-t border-border pt-10">
          <h2 className="page-heading text-lg mb-6">Integrations</h2>
          <div className="space-y-6">
            <AIProviderSettings initialData={aiInitialData} />
            <GoogleCalendarSettings initialAccounts={googleAccounts} />
            <WidgetAccessSettings initialStatus={widgetTokenStatus} />
          </div>
        </section>

        {/* Notifications */}
        <section className="border-t border-border pt-10">
          <h2 className="page-heading text-lg mb-6">Notifications</h2>
          <div className="space-y-6">
            <NotificationSettings />
            <NotificationTypeToggles
              key={JSON.stringify(notificationPreferences)}
              initialPreferences={notificationPreferences}
            />
            <BriefScheduleSettings initial={briefSchedule} />
            <LocationSettings
              initialName={weatherLocation.name}
              initialLat={weatherLocation.latitude}
              initialLon={weatherLocation.longitude}
            />
            <NotificationWeeklyStats initialStats={weeklyStats} />
          </div>
        </section>

        {/* About & Attribution */}
        <section className="border-t border-border pt-10">
          <h2 className="page-heading text-lg mb-3">About</h2>
          <p className="text-sm text-muted-foreground">
            Airport codes and timezones powered by static{" "}
            <a
              href="https://ourairports.com/data/"
              target="_blank"
              rel="noreferrer"
              className="underline hover:text-foreground"
            >
              OurAirports
            </a>{" "}
            data (Public Domain, CC0).
          </p>
        </section>
      </div>
    </div>
  );
}
