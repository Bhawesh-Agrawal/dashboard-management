"use client";

import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTasks, useCourses } from "@/lib/sync/hooks";
import { useProjectsLocal, useSemestersLocal } from "@/lib/sync/read-hooks";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { TaskList } from "@/features/tasks/components/task-list";
import { CreateTaskDialog } from "@/features/tasks/components/task-form";
import { TaskFilters } from "@/features/tasks/components/task-filters";
import { filterActiveCourses } from "@/features/tasks/lib/course-filter";

export interface TasksPageProject {
  id: string;
  name: string;
  color: string | null;
}

function TasksPageInner({
  projects: initialProjects,
  endedSemesterIds: initialEndedSemesterIds,
}: {
  projects?: TasksPageProject[];
  endedSemesterIds?: string[];
}) {
  const searchParams = useSearchParams();
  const status = searchParams.get("status") || "open";
  const project = searchParams.get("project") || "";
  const course = searchParams.get("course") || "";

  const localProjectsState = useProjectsLocal();
  const localSemesters = useSemestersLocal();
  const [mountNowMs] = useState(() => Date.now());

  const projects = useMemo(
    () =>
      initialProjects ??
      localProjectsState.projects.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
      })),
    [initialProjects, localProjectsState.projects]
  );

  const endedSemesterIds = useMemo(() => {
    if (initialEndedSemesterIds) return initialEndedSemesterIds;
    return localSemesters
      .filter((s) => new Date(s.endDate).getTime() < mountNowMs)
      .map((s) => s.id);
  }, [initialEndedSemesterIds, localSemesters, mountNowMs]);

  const tasks = useTasks({
    status: status as "open" | "done" | "all",
    courseId: course || undefined,
    projectId: project || undefined,
  });

  const allCourses = useCourses();

  // Filter courses for display (exclude courses from ended semesters)
  const filterCourses = filterActiveCourses(allCourses, endedSemesterIds).map(
    (c) => ({ id: c.id, name: c.name, color: c.color })
  );

  // All courses for the picker
  const pickerCourses = allCourses.map((c) => ({
    id: c.id,
    name: c.name,
    color: c.color,
    code: c.code,
    semester: null,
  }));

  const openCount = tasks.filter((t) => t.status === "open").length;

  return (
    <div>
      <PageHeader
        title="Tasks"
        subtitle={`${openCount} open`}
        action={<CreateTaskDialog courses={pickerCourses} projects={projects} />}
      />

      <TaskFilters
        projects={projects}
        courses={filterCourses}
      />

      {tasks.length === 0 ? (
        <EmptyState
          title="No tasks yet"
          description="Create your first task to get started."
          action={<CreateTaskDialog courses={pickerCourses} projects={projects} />}
        />
      ) : (
        <TaskList tasks={tasks as any} courses={pickerCourses} projects={projects} />
      )}
    </div>
  );
}

export default function TasksPageClient({
  projects,
  endedSemesterIds,
}: {
  projects?: TasksPageProject[];
  endedSemesterIds?: string[];
}) {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-12">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-border border-t-primary" />
        </div>
      }
    >
      <TasksPageInner
        projects={projects}
        endedSemesterIds={endedSemesterIds}
      />
    </Suspense>
  );
}
