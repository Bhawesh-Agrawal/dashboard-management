import { describe, it, expect, vi, beforeEach } from "vitest";

const { syncMetaStore, outboxRows, taskStore, counter } = vi.hoisted(() => ({
  syncMetaStore: new Map<string, { key: string; value: string; updatedAt: string }>(),
  outboxRows: [] as Array<Record<string, unknown>>,
  taskStore: new Map<string, Record<string, unknown>>(),
  counter: { nextOutboxId: 1 },
}));

function makeTable(store: Map<string, Record<string, unknown>>) {
  return {
    where: (field: string) => ({
      equals: (val: unknown) => ({
        toArray: async () =>
          Array.from(store.values()).filter((r) => r[field] === val),
        count: async () =>
          Array.from(store.values()).filter((r) => r[field] === val).length,
      }),
    }),
    get: async (id: string) => store.get(id),
    bulkGet: async (ids: string[]) => ids.map((id) => store.get(id)),
    put: async (row: Record<string, unknown>) => {
      store.set(String(row.id), row);
    },
    bulkPut: async (rows: Array<Record<string, unknown>>) => {
      for (const row of rows) store.set(String(row.id), row);
    },
    update: async (id: string, patch: Record<string, unknown>) => {
      const prev = store.get(id);
      if (prev) store.set(id, { ...prev, ...patch });
    },
    delete: async (id: string) => {
      store.delete(id);
    },
    bulkDelete: async (ids: string[]) => {
      for (const id of ids) store.delete(id);
    },
    toArray: async () => Array.from(store.values()),
  };
}

function emptyTable() {
  return makeTable(new Map());
}

vi.mock("../db", async () => {
  const actual = await vi.importActual<typeof import("../db")>("../db");
  function buildTable(store: Map<string, Record<string, unknown>>) {
    return {
      where: (field: string) => ({
        equals: (val: unknown) => ({
          toArray: async () =>
            Array.from(store.values()).filter((r) => r[field] === val),
          count: async () =>
            Array.from(store.values()).filter((r) => r[field] === val).length,
        }),
      }),
      get: async (id: string) => store.get(id),
      bulkGet: async (ids: string[]) => ids.map((id) => store.get(id)),
      put: async (row: Record<string, unknown>) => {
        store.set(String(row.id), row);
      },
      bulkPut: async (rows: Array<Record<string, unknown>>) => {
        for (const row of rows) store.set(String(row.id), row);
      },
      update: async (id: string, patch: Record<string, unknown>) => {
        const prev = store.get(id);
        if (prev) store.set(id, { ...prev, ...patch });
      },
      delete: async (id: string) => {
        store.delete(id);
      },
      bulkDelete: async (ids: string[]) => {
        for (const id of ids) store.delete(id);
      },
      toArray: async () => Array.from(store.values()),
    };
  }

  const mockDb = {
    tasks: buildTable(taskStore),
    courses: buildTable(new Map()),
    notes: buildTable(new Map()),
    routines: buildTable(new Map()),
    events: buildTable(new Map()),
    routineCompletions: buildTable(new Map()),
    attendance: buildTable(new Map()),
    classSchedules: buildTable(new Map()),
    assessments: buildTable(new Map()),
    syncMeta: {
      get: async (key: string) => syncMetaStore.get(key),
      put: async (entry: { key: string; value: string; updatedAt: string }) => {
        syncMetaStore.set(entry.key, entry);
      },
    },
    outbox: {
      orderBy: () => ({
        toArray: async () => [...outboxRows],
      }),
      where: (field: string) => ({
        equals: (val: unknown) => ({
          filter: (pred: (r: Record<string, unknown>) => boolean) => ({
            first: async () =>
              outboxRows.find((r) => r[field] === val && pred(r)),
          }),
        }),
      }),
      filter: (pred: (r: Record<string, unknown>) => boolean) => ({
        count: async () => outboxRows.filter(pred).length,
      }),
      add: async (row: Record<string, unknown>) => {
        const id = counter.nextOutboxId++;
        outboxRows.push({ ...row, id });
        return id;
      },
      update: async (id: number, patch: Record<string, unknown>) => {
        const idx = outboxRows.findIndex((r) => r.id === id);
        if (idx >= 0) outboxRows[idx] = { ...outboxRows[idx], ...patch };
      },
      bulkDelete: async (ids: number[]) => {
        const set = new Set(ids);
        for (let i = outboxRows.length - 1; i >= 0; i--) {
          if (set.has(Number(outboxRows[i].id))) outboxRows.splice(i, 1);
        }
      },
    },
    transaction: async (_mode: string, _table: unknown, cb: () => Promise<void>) => cb(),
  };

  return {
    ...actual,
    db: mockDb,
    enqueueOutboxMutation: async (input: {
      table: string;
      op: "upsert" | "delete";
      recordId: string;
      payload: Record<string, unknown>;
    }) => {
      const existing = outboxRows.find(
        (r) => r.recordId === input.recordId && r.table === input.table && r.status !== "syncing"
      );
      if (existing) {
        existing.op = input.op;
        existing.payload =
          input.op === "delete"
            ? input.payload
            : { ...(existing.payload as Record<string, unknown>), ...input.payload };
        existing.status = "pending";
      } else {
        outboxRows.push({
          id: counter.nextOutboxId++,
          clientMutationId: `mut-${counter.nextOutboxId}`,
          table: input.table,
          op: input.op,
          recordId: input.recordId,
          payload: input.payload,
          status: "pending",
          retryCount: 0,
          lastError: null,
          createdAt: new Date().toISOString(),
        });
      }
    },
  };
});

import { syncManager } from "../sync-manager";

describe("Phase 3 Delta Sync & Batched Outbox Flush", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    syncMetaStore.clear();
    outboxRows.length = 0;
    taskStore.clear();
    counter.nextOutboxId = 1;
    Object.defineProperty(globalThis, "navigator", {
      value: { onLine: true },
      configurable: true,
    });
  });

  it("pullAll passes since cursor, batches merges, respects tombstones on clean rows only, and updates cursor", async () => {
    syncMetaStore.set("lastDeltaCursor", {
      key: "lastDeltaCursor",
      value: "2026-04-01T00:00:00.000Z",
      updatedAt: "2026-04-01T00:00:00.000Z",
    });

    taskStore.set("t-clean-delete", { id: "t-clean-delete", title: "Gone", dirty: 0, _deleted: 0 });
    taskStore.set("t-dirty-keep", { id: "t-dirty-keep", title: "Local edit", dirty: 1, _deleted: 0 });

    const fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith("/api/sync/write")) {
        // Simulate offline/rejected push for dirty local edit so mergeTable conflict-preservation is tested
        return { ok: false, status: 500, json: async () => ({ error: "Offline" }) };
      }
      if (url.startsWith("/api/sync/delta")) {
        return {
          ok: true,
          json: async () => ({
            serverCursor: "2026-04-02T12:00:00.000Z",
            tasks: [
              { id: "t-new", title: "Server task", updatedAt: "2026-04-02T11:00:00.000Z" },
              { id: "t-dirty-keep", title: "Stale server", updatedAt: "2026-04-02T11:00:00.000Z" },
            ],
            courses: [],
            notes: [],
            routines: [],
            events: [],
            routineCompletions: [],
            attendance: [],
            classSchedules: [],
            assessments: [],
            deleted: {
              tasks: ["t-clean-delete", "t-dirty-keep"],
            },
          }),
        };
      }
      return { ok: true, json: async () => ({ updatedAt: "2026-04-02T12:00:00.000Z" }) };
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await syncManager.pullAll();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/sync/delta?since=2026-04-01T00%3A00%3A00.000Z",
      expect.objectContaining({ credentials: "include" })
    );
    expect(taskStore.has("t-clean-delete")).toBe(false);
    expect(taskStore.get("t-dirty-keep")?.title).toBe("Local edit");
    expect(taskStore.get("t-new")?.title).toBe("Server task");
    expect(syncMetaStore.get("lastDeltaCursor")?.value).toBe("2026-04-02T12:00:00.000Z");
  });

  it("pushDirtyRows flushes outbox mutations in a single POST /api/sync/push batch", async () => {
    taskStore.set("t1", { id: "t1", title: "Task 1", dirty: 1, _deleted: 0 });
    taskStore.set("t2", { id: "t2", title: "Task 2", dirty: 1, _deleted: 0 });

    outboxRows.push(
      {
        id: 1,
        clientMutationId: "c-1",
        table: "tasks",
        op: "upsert",
        recordId: "t1",
        payload: { title: "Task 1" },
        status: "pending",
        retryCount: 0,
        lastError: null,
        createdAt: "2026-04-02T10:00:00.000Z",
      },
      {
        id: 2,
        clientMutationId: "c-2",
        table: "tasks",
        op: "upsert",
        recordId: "t2",
        payload: { title: "Task 2" },
        status: "pending",
        retryCount: 0,
        lastError: null,
        createdAt: "2026-04-02T10:00:01.000Z",
      }
    );

    const pushFetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        results: [
          { clientMutationId: "c-1", ok: true, recordId: "t1", updatedAt: "2026-04-02T10:01:00.000Z" },
          { clientMutationId: "c-2", ok: true, recordId: "t2", updatedAt: "2026-04-02T10:01:00.000Z" },
        ],
      }),
    }));
    globalThis.fetch = pushFetch as unknown as typeof fetch;

    await syncManager.pushDirtyRows();

    expect(pushFetch).toHaveBeenCalledTimes(1);
    expect(pushFetch).toHaveBeenCalledWith(
      "/api/sync/push",
      expect.objectContaining({ method: "POST" })
    );
    expect(outboxRows).toHaveLength(0);
    expect(taskStore.get("t1")?.dirty).toBe(0);
    expect(taskStore.get("t2")?.dirty).toBe(0);
  });
});
