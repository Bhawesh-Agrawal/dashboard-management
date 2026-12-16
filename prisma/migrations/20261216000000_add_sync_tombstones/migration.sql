-- CreateTable
CREATE TABLE "sync_tombstones" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "table_name" TEXT NOT NULL,
    "record_id" TEXT NOT NULL,
    "deleted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_tombstones_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sync_tombstones_user_id_deleted_at_idx" ON "sync_tombstones"("user_id", "deleted_at");

-- CreateIndex
CREATE INDEX "sync_tombstones_table_name_deleted_at_idx" ON "sync_tombstones"("table_name", "deleted_at");
