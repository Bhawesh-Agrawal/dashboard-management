"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { createDsaProblem } from "../lib/problem-actions";
import { syncDexieAfterServerAction } from "@/lib/sync/local-mutations";
import { DSA_DIFFICULTIES, type DsaDifficultyValue } from "../lib/schemas";

interface AddProblemDialogProps {
  open: boolean;
  onClose: () => void;
  topics: Array<{ id: string; name: string; order: number }>;
  defaultTopicId?: string;
}

export function AddProblemDialog({
  open,
  onClose,
  topics,
  defaultTopicId,
}: AddProblemDialogProps) {
  const router = useRouter();
  const defaultTopicName =
    topics.find((t) => t.id === defaultTopicId)?.name ?? topics[0]?.name ?? "";

  const [topicSelection, setTopicSelection] = useState<string>(
    defaultTopicName || "__new__"
  );
  const [customTopic, setCustomTopic] = useState("");
  const [subtopic, setSubtopic] = useState("");
  const [title, setTitle] = useState("");
  const [difficulty, setDifficulty] = useState<"" | DsaDifficultyValue>("medium");
  const [sourceUrl, setSourceUrl] = useState("");
  const [platformId, setPlatformId] = useState("");
  const [orderStr, setOrderStr] = useState("");
  const [tagsStr, setTagsStr] = useState("");
  const [importKey, setImportKey] = useState("");
  const [isPending, startTransition] = useTransition();

  if (!open) return null;

  const effectiveTopicName =
    topicSelection === "__new__" ? customTopic.trim() : topicSelection.trim();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!effectiveTopicName) {
      toast.error("Please select or enter a topic.");
      return;
    }
    if (!title.trim()) {
      toast.error("Please enter a problem title.");
      return;
    }

    const parsedOrder =
      orderStr.trim() !== "" && Number.isInteger(Number(orderStr.trim()))
        ? Number(orderStr.trim())
        : undefined;

    const tags = tagsStr
      .split(/[;,]/)
      .map((t) => t.trim())
      .filter(Boolean);

    startTransition(async () => {
      try {
        const res = await createDsaProblem({
          topicName: effectiveTopicName,
          subtopic: subtopic.trim(),
          title: title.trim(),
          difficulty: difficulty === "" ? null : difficulty,
          sourceUrl: sourceUrl.trim(),
          platform: "",
          platformId: platformId.trim() || null,
          orderInTopic: parsedOrder,
          tags,
          importKey: importKey.trim(),
        });

        if (!res.ok) {
          toast.error(res.error);
          return;
        }

        toast.success(`Added "${title.trim()}"`);
        syncDexieAfterServerAction();
        setTitle("");
        setSubtopic("");
        setSourceUrl("");
        setPlatformId("");
        setOrderStr("");
        setTagsStr("");
        setImportKey("");
        onClose();
        router.refresh();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Failed to add problem.");
      }
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-background/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-dsa-problem-title"
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-border bg-card p-5 shadow-lg space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id="add-dsa-problem-title" className="text-base font-semibold text-foreground">
            Add New Problem
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Topic *</span>
              <select
                value={topicSelection}
                onChange={(e) => setTopicSelection(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
              >
                {topics.map((t) => (
                  <option key={t.id} value={t.name}>
                    #{t.order} {t.name}
                  </option>
                ))}
                <option value="__new__">+ New topic...</option>
              </select>
            </label>

            {topicSelection === "__new__" ? (
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">New Topic Name *</span>
                <input
                  type="text"
                  value={customTopic}
                  onChange={(e) => setCustomTopic(e.target.value)}
                  placeholder="e.g. Hashing"
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
              </label>
            ) : (
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Subtopic</span>
                <input
                  type="text"
                  value={subtopic}
                  onChange={(e) => setSubtopic(e.target.value)}
                  placeholder="e.g. Hash Maps"
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
              </label>
            )}
          </div>

          {topicSelection === "__new__" && (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Subtopic</span>
              <input
                type="text"
                value={subtopic}
                onChange={(e) => setSubtopic(e.target.value)}
                placeholder="e.g. Hash Maps"
                className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
              />
            </label>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Problem Title *</span>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Group Anagrams"
              className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Difficulty</span>
              <select
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as "" | DsaDifficultyValue)}
                className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
              >
                <option value="">Unspecified</option>
                {DSA_DIFFICULTIES.map((d) => (
                  <option key={d} value={d}>
                    {d.charAt(0).toUpperCase() + d.slice(1)}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Platform ID</span>
              <input
                type="text"
                value={platformId}
                onChange={(e) => setPlatformId(e.target.value)}
                placeholder="e.g. 49"
                className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Order in Topic</span>
              <input
                type="number"
                min={0}
                value={orderStr}
                onChange={(e) => setOrderStr(e.target.value)}
                placeholder="Auto"
                className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Source URL</span>
            <input
              type="url"
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="https://leetcode.com/problems/group-anagrams/"
              className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground">
                Tags (comma or ; separated)
              </span>
              <input
                type="text"
                value={tagsStr}
                onChange={(e) => setTagsStr(e.target.value)}
                placeholder="hash-map; sorting"
                className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground">
                Import Key (optional)
              </span>
              <input
                type="text"
                value={importKey}
                onChange={(e) => setImportKey(e.target.value)}
                placeholder="e.g. leetcode-49"
                className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
              />
            </label>
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isPending}
              className="min-h-[44px]"
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending} className="min-h-[44px]">
              {isPending ? "Adding..." : "Add Problem"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
