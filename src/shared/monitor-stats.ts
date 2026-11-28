import type { MonitorStudentRowDto } from "./types";

export interface TimelineBucketDto {
  label: string;
  startedCumulative: number;
  submittedCumulative: number;
}

/**
 * Tổng hợp biểu đồ tiến độ bắt đầu thi & nộp bài theo từng mốc 5 phút.
 */
export function buildExamTimelineBuckets(
  students: MonitorStudentRowDto[],
  actualStartAtIso: string | null,
  durationMinutes: number
): TimelineBucketDto[] {
  const startedTimes = students
    .map((s) => (s.startedAt ? new Date(s.startedAt).getTime() : null))
    .filter((t): t is number => t !== null);
  const submittedTimes = students
    .map((s) => (s.submittedAt ? new Date(s.submittedAt).getTime() : null))
    .filter((t): t is number => t !== null);

  if (startedTimes.length === 0 && !actualStartAtIso) {
    return [];
  }

  const originMs = actualStartAtIso
    ? new Date(actualStartAtIso).getTime()
    : Math.min(...startedTimes);

  const stepMinutes = 5;
  const totalBuckets = Math.max(1, Math.ceil(Math.max(durationMinutes, 15) / stepMinutes));
  const buckets: TimelineBucketDto[] = [];

  for (let i = 1; i <= totalBuckets; i++) {
    const minutesMark = i * stepMinutes;
    const cutoffMs = originMs + minutesMark * 60 * 1000;
    const startedCumulative = startedTimes.filter((t) => t <= cutoffMs).length;
    const submittedCumulative = submittedTimes.filter((t) => t <= cutoffMs).length;
    buckets.push({
      label: `${minutesMark}p`,
      startedCumulative,
      submittedCumulative,
    });
  }

  return buckets;
}

export function computeSubmissionRate(submitted: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((submitted / total) * 100);
}
