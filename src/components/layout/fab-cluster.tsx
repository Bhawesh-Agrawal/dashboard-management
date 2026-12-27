"use client";

import { useState, useEffect, useTransition } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  Plus,
  Sparkles,
  CheckSquare,
  FileText,
  Ticket,
  MessageSquare,
} from "lucide-react";
import {
  getCoursesForPicker,
  getProjectsForPicker,
} from "@/features/tasks/lib/actions";
import {
  createTask as createTaskOffline,
  createNote as createNoteOffline,
} from "@/lib/sync/hooks";
import { parseQuickCaptureAction } from "@/features/notes/lib/actions-nlp";
import type { ParsedCapture } from "@/features/notes/lib/nlp-parsing";
import type { LinkToOption } from "@/features/tasks/components/link-to-picker";
import { useHideMobileNav } from "@/lib/ui/fullscreen-flow";
import { TaskForm, type TaskFormData } from "@/features/tasks/components/TaskForm";
import { CaptureSheet } from "@/features/notes/components/CaptureSheet";
import { getTicketAiConsentAction } from "@/features/tickets/lib/consent-actions";
import { saveTripAction } from "@/features/tickets/lib/trip-actions";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const TripReviewClient = dynamic(
  () =>
    import("@/features/tickets/components/trip-review-client").then(
      (mod) => mod.TripReviewClient
    ),
  {
    ssr: false,
    loading: () => (
      <div className="space-y-3 py-4">
        <div className="h-20 rounded-xl bg-muted animate-pulse" />
        <div className="h-32 rounded-xl bg-muted animate-pulse" />
      </div>
    ),
  }
);

export function FabCluster() {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [ticketOpen, setTicketOpen] = useState(false);

  useHideMobileNav(
    "fab-capture",
    taskOpen || captureOpen || aiOpen || ticketOpen
  );

  const [loading, setLoading] = useState(false);
  const [parsing, startParsingTransition] = useTransition();
  const [parsed, setParsed] = useState<ParsedCapture | null>(null);
  const [rawAiInput, setRawAiInput] = useState("");

  const [courses, setCourses] = useState<LinkToOption[]>([]);
  const [projects, setProjects] = useState<LinkToOption[]>([]);

  const [ticketConsent, setTicketConsent] = useState<{
    loaded: boolean;
    enabled: boolean;
    at: string | null;
    timezone: string;
  }>({
    loaded: false,
    enabled: false,
    at: null,
    timezone: "UTC",
  });

  // Close speed-dial menu on Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  // Lazy-load task pickers when Task dialog opens
  useEffect(() => {
    if (taskOpen && courses.length === 0) {
      Promise.all([getCoursesForPicker(), getProjectsForPicker()])
        .then(([c, p]) => {
          setCourses(c);
          setProjects(p);
        })
        .catch(() => {});
    }
  }, [taskOpen, courses.length]);

  // Lazy-load ticket consent & browser timezone when Ticket dialog opens
  useEffect(() => {
    if (!ticketOpen || ticketConsent.loaded) return;
    const tz =
      typeof Intl !== "undefined"
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
        : "UTC";
    getTicketAiConsentAction()
      .then((res) => {
        setTicketConsent({
          loaded: true,
          enabled: res.ticketAiEnabled,
          at: res.ticketAiConsentAt,
          timezone: tz,
        });
      })
      .catch(() => {
        setTicketConsent({
          loaded: true,
          enabled: false,
          at: null,
          timezone: tz,
        });
      });
  }, [ticketOpen, ticketConsent.loaded]);

  function handleAiOpenChange(nextOpen: boolean) {
    setAiOpen(nextOpen);
    if (!nextOpen) {
      setParsed(null);
      setRawAiInput("");
    }
  }

  async function handleTaskSubmit(data: TaskFormData) {
    setLoading(true);
    try {
      await createTaskOffline({
        title: data.title,
        notes: data.notes,
        dueDate: data.dueDate ? new Date(data.dueDate).toISOString() : undefined,
        scheduledStart: data.scheduledStart ?? null,
        scheduledEnd: data.scheduledEnd ?? null,
        priority: data.priority,
        courseId: data.courseId || undefined,
        projectId: data.projectId || undefined,
        estimatedDuration: data.estimatedDuration,
      });
    } finally {
      setLoading(false);
      setTaskOpen(false);
    }
  }

  function handleParse() {
    if (!rawAiInput.trim()) return;
    startParsingTransition(async () => {
      const result = await parseQuickCaptureAction(rawAiInput);
      setParsed(result);
    });
  }

  function handleAskAssistant(promptOverride?: string) {
    const prompt = (promptOverride ?? rawAiInput).trim() || "What does my day look like?";
    handleAiOpenChange(false);
    router.push(`/ask?prompt=${encodeURIComponent(prompt)}`);
  }

  async function handleAiSave() {
    setLoading(true);
    try {
      if (parsed) {
        if (parsed.type === "task" && parsed.title) {
          await createTaskOffline({
            title: parsed.title,
            notes: parsed.content,
            dueDate: parsed.dueDate ? new Date(parsed.dueDate).toISOString() : undefined,
            courseId: parsed.courseId || undefined,
            priority: 2,
          });
        } else {
          await createNoteOffline({
            content: parsed.content,
            tags: parsed.tags,
            courseId: parsed.courseId || undefined,
          });
        }
      }
    } finally {
      setLoading(false);
      handleAiOpenChange(false);
    }
  }

  const actions = [
    {
      id: "ticket",
      label: "Add Ticket",
      icon: Ticket,
      delayMs: 90,
      onSelect: () => {
        setMenuOpen(false);
        setTicketOpen(true);
      },
    },
    {
      id: "ai",
      label: "AI",
      icon: Sparkles,
      delayMs: 60,
      onSelect: () => {
        setMenuOpen(false);
        setAiOpen(true);
      },
    },
    {
      id: "capture",
      label: "Capture Note",
      icon: FileText,
      delayMs: 30,
      onSelect: () => {
        setMenuOpen(false);
        setCaptureOpen(true);
      },
    },
    {
      id: "task",
      label: "Add Task",
      icon: CheckSquare,
      delayMs: 0,
      onSelect: () => {
        setMenuOpen(false);
        setTaskOpen(true);
      },
    },
  ];

  return (
    <>
      {/* Backdrop when speed-dial is open */}
      <div
        aria-hidden="true"
        onClick={() => setMenuOpen(false)}
        className={cn(
          "fixed inset-0 z-30 bg-background/55 backdrop-blur-[2px] transition-opacity duration-200",
          menuOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        )}
      />

      {/* Vertical Speed-Dial FAB Stack */}
      <div className="fixed bottom-[calc(4.75rem+max(0.75rem,env(safe-area-inset-bottom,0.75rem)))] right-4 lg:bottom-6 lg:right-6 z-40 flex flex-col items-end">
        <div
          aria-hidden={!menuOpen}
          className={cn(
            "flex flex-col items-end gap-2.5 mb-3",
            !menuOpen && "pointer-events-none"
          )}
        >
          {actions.map((action) => (
            <button
              key={action.id}
              type="button"
              tabIndex={menuOpen ? 0 : -1}
              aria-label={action.label}
              onClick={action.onSelect}
              style={{
                transitionDelay: menuOpen ? `${action.delayMs}ms` : "0ms",
              }}
              className={cn(
                "group flex items-center gap-2.5 min-h-[44px] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 touch-manipulation",
                menuOpen
                  ? "opacity-100 translate-y-0 scale-100 pointer-events-auto"
                  : "opacity-0 translate-y-4 scale-90 pointer-events-none"
              )}
            >
              <span className="rounded-full border border-border bg-card/95 backdrop-blur-md px-3 py-1.5 text-xs font-medium text-foreground shadow-sm">
                {action.label}
              </span>
              <span className="h-11 w-11 rounded-full border border-border bg-card text-foreground shadow-md flex items-center justify-center group-hover:bg-accent transition-colors">
                <action.icon className="h-4 w-4" aria-hidden="true" />
              </span>
            </button>
          ))}
        </div>

        <button
          type="button"
          aria-label={menuOpen ? "Close quick actions" : "Quick add"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((prev) => !prev)}
          className="h-12 w-12 rounded-full bg-foreground text-background shadow-lg flex items-center justify-center hover:bg-foreground/90 transition-all duration-200 active:scale-95 touch-manipulation"
        >
          <Plus
            className={cn(
              "h-5 w-5 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
              menuOpen && "rotate-45"
            )}
            aria-hidden="true"
          />
        </button>
      </div>

      {/* 1. Dedicated Add Task Popup */}
      <Dialog open={taskOpen} onOpenChange={setTaskOpen}>
        <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-md max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">Add Task</DialogTitle>
          </DialogHeader>
          <TaskForm
            mode="quick"
            courses={courses}
            projects={projects}
            onSubmit={handleTaskSubmit}
            loading={loading}
            submitLabel={loading ? "Adding..." : "Add Task"}
          />
        </DialogContent>
      </Dialog>

      {/* 2. Dedicated Capture Note Sheet */}
      <CaptureSheet open={captureOpen} onOpenChange={setCaptureOpen} />

      {/* 3. Dedicated AI Popup (Ask Assistant or AI Parse) */}
      <Dialog open={aiOpen} onOpenChange={handleAiOpenChange}>
        <DialogContent className="max-w-[calc(100%-2rem)] sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">AI</DialogTitle>
          </DialogHeader>

          {!parsed ? (
            <div className="space-y-4 mt-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleAskAssistant("What does my day look like?")}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-border bg-secondary px-3 text-xs font-medium text-secondary-foreground hover:bg-secondary/80 transition-colors"
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  Ask about today
                </button>
              </div>

              <div className="space-y-2">
                <label htmlFor="fab-ai-input" className="section-label">
                  Ask anything or parse a note / task
                </label>
                <textarea
                  id="fab-ai-input"
                  name="content"
                  autoFocus
                  rows={4}
                  value={rawAiInput}
                  onChange={(e) => setRawAiInput(e.target.value)}
                  className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-none"
                  placeholder="Ask a question about your schedule, or type a note/task to parse..."
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                      handleParse();
                    }
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleParse}
                  disabled={!rawAiInput.trim() || parsing}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-border bg-secondary px-4 text-sm font-medium text-secondary-foreground hover:bg-secondary/80 disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  {parsing ? "Parsing..." : "Parse Task / Note"}
                </button>
                <button
                  type="button"
                  onClick={() => handleAskAssistant()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                  <MessageSquare className="h-4 w-4" aria-hidden="true" />
                  Ask AI
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4 mt-2">
              <div className="rounded-md border border-input bg-muted/50 p-3">
                <div className="flex items-center gap-2 mb-2">
                  {parsed.type === "task" ? (
                    <CheckSquare className="h-4 w-4 text-primary" />
                  ) : (
                    <FileText className="h-4 w-4 text-foreground" />
                  )}
                  <span className="text-sm font-medium capitalize">
                    {parsed.type}
                  </span>
                  {parsed.courseName && (
                    <span className="text-xs bg-muted rounded px-1.5 py-0.5">
                      {parsed.courseName}
                    </span>
                  )}
                </div>
                {parsed.title && (
                  <p className="text-sm font-medium mb-1">{parsed.title}</p>
                )}
                <p className="text-sm text-muted-foreground mb-2">
                  {parsed.content}
                </p>
                <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                  {parsed.dueDate && (
                    <span className="bg-muted rounded px-1.5 py-0.5">
                      Due: {new Date(parsed.dueDate).toLocaleDateString()}
                    </span>
                  )}
                  {parsed.tags.map((tag) => (
                    <span key={tag} className="bg-muted rounded px-1.5 py-0.5">
                      #{tag}
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setParsed(null)}
                  className="min-h-[44px] px-3 text-xs text-muted-foreground hover:text-foreground"
                >
                  Edit Input
                </button>
                <button
                  type="button"
                  onClick={handleAiSave}
                  disabled={loading}
                  className="inline-flex min-h-[44px] items-center px-4 rounded-md bg-primary text-primary-foreground text-sm hover:bg-primary/90 disabled:opacity-50"
                >
                  {loading ? "Saving..." : "Save"}
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* 4. Dedicated Add Ticket Popup */}
      <Dialog open={ticketOpen} onOpenChange={setTicketOpen}>
        <DialogContent className="max-w-[calc(100%-1.5rem)] sm:max-w-2xl max-h-[88dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-serif text-xl">
              Add Ticket &amp; Trip
            </DialogTitle>
          </DialogHeader>
          {ticketOpen && (
            <TripReviewClient
              compact
              initialConsentEnabled={ticketConsent.enabled}
              initialConsentAt={ticketConsent.at}
              userTimezone={ticketConsent.timezone}
              onDiscard={() => setTicketOpen(false)}
              onSaveTrip={async (payload) => {
                const res = await saveTripAction(payload);
                setTicketOpen(false);
                return res;
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
