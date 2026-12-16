import { SemesterDetailClient } from "@/features/semesters/components/semester-detail-client";

export default async function SemesterDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <SemesterDetailClient semesterId={id} backHref="/semesters" />;
}
