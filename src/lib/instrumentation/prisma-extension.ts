/**
 * Prisma query extension that records per-query timing into the
 * request-scoped AsyncLocalStorage context.
 */
import { Prisma } from "@prisma/client";
import { recordDbQuery } from "./request-context";

export const timingExtension = Prisma.defineExtension({
  name: "request-timing",
  query: {
    $allModels: {
      async $allOperations({ operation, model, args, query }) {
        const start = Date.now();
        try {
          return await query(args);
        } finally {
          recordDbQuery(Date.now() - start);
        }
      },
    },
  },
});
