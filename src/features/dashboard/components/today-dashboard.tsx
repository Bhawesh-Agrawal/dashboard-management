"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { DashboardGrid } from "./dashboard-grid";
import { TopThree } from "@/features/dashboard/components/top-three";
import { AllOpenTasks } from "@/features/dashboard/components/all-open-tasks";
import { UpNext } from "@/features/dashboard/components/up-next";
import { AttendanceAlerts } from "@/features/dashboard/components/attendance-alerts";
import { SemesterSnapshot } from "@/features/dashboard/components/semester-snapshot";
import { TomorrowRoutines } from "@/features/dashboard/components/tomorrow-routines";
import { OngoingProjects } from "@/features/dashboard/components/ongoing-projects";
import { DailyTimeline } from "@/features/dashboard/components/daily-timeline";
import { FocusCarousel } from "@/features/dashboard/components/focus-carousel";
import { TodayClassesCard } from "@/features/attendance/components/today-classes-card";
import { DsaTodayCard } from "@/features/dsa/components/dsa-today-card";
import type { DsaDueSummary } from "@/features/dsa/lib/summary";
import { FocusTodayCard } from "@/features/focus/components/focus-today-card";
import type { FocusTodaySummary } from "@/features/focus/lib/analytics-pure";
import { WeeklyFocusHoursCard } from "@/features/focus/components/weekly-focus-hours-card";
import type { WeeklyFocusSessionInput } from "@/features/focus/lib/weekly-hours";
import {
  WeatherTodayCard,
  type TodayWeatherSummary,
} from "@/features/dashboard/components/weather-today-card";
import {
  BriefTodayCard,
  type BriefTodaySummary,
} from "@/features/briefs/components/brief-today-card";
import { NextTripCard } from "@/features/tickets/components/next-trip-card";
import type { NextTripSummary } from "@/features/tickets/lib/queries";
import dynamic from "next/dynamic";
import { resolveLayout, type WidgetId } from "../lib/widget-registry";
import { filterUpNextDeadlines } from "../lib/up-next";
import type { DashboardData } from "@/types";
import type { ReactNode } from "react";

const ContributionGraph = dynamic(
  () => import("@/features/dashboard/components/contribution-graph").then((mod) => mod.ContributionGraph),
  { loading: () => <div className="h-32 bg-muted animate-pulse rounded-md" /> }
);

const ReviewPreviewWidget = dynamic(
  () => import("@/features/reviews/components/review-preview-widget").then((mod) => mod.ReviewPreviewWidget),
  { loading: () => <div className="h-24 bg-muted animate-pulse rounded-md" /> }
);

export function TodayDashboard({
  data,
  widgetOrder,
  hiddenWidgets,
  userId,
  dsaSummary,
  focusSummary,
  weeklyFocusSessions,
  focusTodayStr,
  weatherSummary = null,
  weatherSlot,
  briefSummary = null,
  todayAcademicLines,
  nextTrip = null,
}: {
  data: DashboardData;
  widgetOrder: string[];
  hiddenWidgets: string[];
  userId: string;
  dsaSummary?: DsaDueSummary | null;
  focusSummary?: FocusTodaySummary | null;
  weeklyFocusSessions?: WeeklyFocusSessionInput[];
  focusTodayStr?: string;
  weatherSummary?: TodayWeatherSummary | null;
  weatherSlot?: ReactNode;
  briefSummary?: BriefTodaySummary | null;
  todayAcademicLines?: string[];
  nextTrip?: NextTripSummary | null;
}) {
  const [layout, setLayout] = useState(() => resolveLayout(widgetOrder));
  const today = new Date();
  const fallbackTodayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  // Listen for layout changes from drag-and-drop
  useEffect(() => {
    const handler = (e: CustomEvent) => {
      setLayout({
        main: e.detail.mainWidgets,
        sidebar: e.detail.sidebarWidgets,
      });
    };
    window.addEventListener("dashboard-layout-change", handler as EventListener);
    return () => window.removeEventListener("dashboard-layout-change", handler as EventListener);
  }, []);

  const renderWidget = (id: WidgetId) => {
    switch (id) {
      case "TopThree":
        return <TopThree tasks={data.topTasks} />;
      case "DailyTimeline":
        return (
          <DailyTimeline
            classes={data.todayClasses}
            deadlines={data.upcomingDeadlines}
            routines={data.routines}
          />
        );
      case "UpNext":
        return (
          <UpNext
            deadlines={filterUpNextDeadlines(data.upcomingDeadlines, today)}
          />
        );
      case "AllOpenTasks":
        return <AllOpenTasks tasks={data.allOpenTasks} />;
      case "OngoingProjects":
        return <OngoingProjects projects={data.activeProjects} />;
      case "ReviewPreviewWidget":
        return (
          <ReviewPreviewWidget
            review={data.latestReview}
            unviewedCount={data.unviewedReviewCount}
          />
        );
      case "AttendanceAlerts":
        if (data.hasCurrentSemester === false) return null;
        return <AttendanceAlerts alerts={data.attendanceAlerts} />;
      case "TomorrowRoutines":
        return (
          <TomorrowRoutines
            routines={data.tomorrowRoutines.filter(
              (tr) => !data.routines.some((r) => r.id === tr.id)
            )}
          />
        );
      case "FocusCarousel":
        return (
          <FocusCarousel
            streakData={data.streakData}
            topTasks={data.topTasks}
            todayClasses={data.todayClasses}
            routines={data.routines}
          />
        );
      case "SemesterSnapshot":
        if (data.hasCurrentSemester === false) return null;
        return <SemesterSnapshot sgpa={data.sgpa} cgpa={data.cgpa} />;
      case "ContributionGraph":
        return (
          <ContributionGraph
            streakData={data.streakData}
            todayStr={focusTodayStr ?? fallbackTodayStr}
          />
        );
      case "ActiveUpcoming":
        if (data.hasCurrentSemester === false) return null;
        return <TodayClassesCard todayClasses={data.todayClasses} />;
      case "DsaSummary":
        return <DsaTodayCard summary={dsaSummary} />;
      case "FocusToday":
        return <FocusTodayCard summary={focusSummary} />;
      case "WeeklyFocusHours":
        return (
          <WeeklyFocusHoursCard
            sessions={weeklyFocusSessions ?? []}
            todayStr={focusTodayStr ?? fallbackTodayStr}
            title="Weekly Focus Hours"
          />
        );
      default:
        return null;
    }
  };

  const urgentAcademicLines = (todayAcademicLines ?? []).filter(
    (line) => line.startsWith("Today") || line.startsWith("Tomorrow")
  );
  const semesterCountdownLines = (todayAcademicLines ?? []).filter(
    (line) => !line.startsWith("Today") && !line.startsWith("Tomorrow")
  );

  return (
    <div className="space-y-6">
      {urgentAcademicLines.length > 0 && (
        <div className="rounded-lg border border-border bg-card px-4 py-3 text-sm space-y-1">
          <p className="section-label">Academic Calendar</p>
          {urgentAcademicLines.map((line, i) => (
            <p key={i} className="text-foreground">
              {line}
            </p>
          ))}
        </div>
      )}
      <NextTripCard nextTrip={nextTrip} />
      {weatherSlot ?? <WeatherTodayCard weather={weatherSummary} />}
      <BriefTodayCard summary={briefSummary} />
      <DashboardGrid
        mainWidgets={layout.main}
        sidebarWidgets={layout.sidebar}
        hiddenWidgets={hiddenWidgets}
        renderWidget={renderWidget}
      />
      {!hiddenWidgets.includes("ContributionGraph") && (
        <div className="md:pl-8">
          <ContributionGraph
            streakData={data.streakData}
            todayStr={focusTodayStr ?? fallbackTodayStr}
          />
        </div>
      )}
      {(semesterCountdownLines.length > 0 ||
        (data.hasCurrentSemester === false &&
          data.upcomingSemester &&
          !data.upcomingSemester.hasTimetable) ||
        (data.hasCurrentSemester === false && !data.upcomingSemester)) && (
        <div className="space-y-3">
          {semesterCountdownLines.length > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm">
              <div className="space-y-0.5">
                <p className="section-label">Upcoming Semester</p>
                {semesterCountdownLines.map((line, i) => (
                  <p key={i} className="text-foreground">
                    {line}
                  </p>
                ))}
              </div>
              <Link
                href="/semesters"
                prefetch={false}
                className="text-xs font-medium text-primary hover:underline min-h-[44px] inline-flex items-center shrink-0"
              >
                Semesters
              </Link>
            </div>
          )}
          {data.hasCurrentSemester === false &&
          data.upcomingSemester &&
          !data.upcomingSemester.hasTimetable ? (
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
              <span className="text-foreground">
                Semester starts in {data.upcomingSemester.daysUntilStart}{" "}
                {data.upcomingSemester.daysUntilStart === 1 ? "day" : "days"}, timetable not added yet
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href="/semesters/setup"
                  className="inline-flex items-center justify-center rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 min-h-[44px]"
                >
                  Setup semester
                </Link>
                <Link
                  href={`/semesters/${data.upcomingSemester.id}/timetable`}
                  className="inline-flex items-center justify-center rounded-md border border-border px-3 py-2 text-xs font-medium text-foreground hover:bg-accent min-h-[44px]"
                >
                  Add timetable
                </Link>
                <Link
                  href={`/semesters/${data.upcomingSemester.id}/calendar`}
                  className="inline-flex items-center justify-center rounded-md border border-border px-3 py-2 text-xs font-medium text-foreground hover:bg-accent min-h-[44px]"
                >
                  Academic calendar
                </Link>
              </div>
            </div>
          ) : (
            data.hasCurrentSemester === false &&
            !data.upcomingSemester && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm">
                <span className="text-muted-foreground">No active semester</span>
                <Link
                  href="/semesters/setup"
                  className="font-medium text-primary hover:underline min-h-[44px] inline-flex items-center"
                >
                  Add semester
                </Link>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
