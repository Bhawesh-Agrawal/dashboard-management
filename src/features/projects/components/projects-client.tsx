"use client";

import { useMemo } from "react";
import { useProjectsLocal } from "@/lib/sync/read-hooks";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { ProjectList } from "@/features/projects/components/project-list";
import { CreateProjectDialog } from "@/features/projects/components/project-form";

export function ProjectsClient() {
  const { projects, milestones, domains } = useProjectsLocal();

  const projectRows = useMemo(() => {
    const milestonesByProject = new Map<string, Array<{ isDone: boolean; weight: number }>>();
    for (const m of milestones) {
      const list = milestonesByProject.get(m.projectId) ?? [];
      list.push({ isDone: m.isDone, weight: m.weight });
      milestonesByProject.set(m.projectId, list);
    }

    return projects.map((p) => {
      const ms = milestonesByProject.get(p.id) ?? [];
      return {
        id: p.id,
        name: p.name,
        description: p.description,
        color: p.color,
        status: p.status,
        createdAt: new Date(p.createdAt),
        domain: p.domainId
          ? { id: p.domainId, name: p.domainName ?? "Domain", color: p.domainColor }
          : null,
        _count: { milestones: ms.length, tasks: 0 },
        milestones: ms,
      };
    });
  }, [projects, milestones]);

  return (
    <div>
      <PageHeader
        title="Projects"
        subtitle={`${projectRows.length} project${projectRows.length !== 1 ? "s" : ""}`}
        action={<CreateProjectDialog domains={domains} />}
      />
      {projectRows.length === 0 ? (
        <EmptyState
          title="No projects yet"
          description="Create your first non-academic project to start tracking milestones and tasks."
          action={<CreateProjectDialog domains={domains} />}
        />
      ) : (
        <ProjectList projects={projectRows} />
      )}
    </div>
  );
}
