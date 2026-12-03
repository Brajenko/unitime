import type { GridCell, Meeting } from "./types";
import { clockIn, dayLabelIn } from "./tz";

/** Клетки сетки, попавшие во встречи: индекс клетки → встреча. Сравниваем моменты времени, пояс не важен. */
export function meetingCellKeys(cells: GridCell[], meetings: Meeting[]): Map<number, Meeting> {
  const result = new Map<number, Meeting>();
  if (meetings.length === 0) {
    return result;
  }
  const spans = meetings.map((meeting) => ({
    meeting,
    start: Date.parse(meeting.start),
    end: Date.parse(meeting.end),
  }));
  cells.forEach((cell, index) => {
    const cellStart = Date.parse(cell.start);
    const cellEnd = Date.parse(cell.end);
    const hit = spans.find((span) => span.start < cellEnd && span.end > cellStart);
    if (hit) {
      result.set(index, hit.meeting);
    }
  });
  return result;
}

type MeetingBlock = {
  meeting: Meeting;
  day: number;
  firstRow: number;
  lastRow: number;
  insetStart: number;
  insetEnd: number;
};

/** Один блок на видимый отрезок встречи в каждом дне. Отступы пропорциональны части строки. */
export function meetingBlocks(cells: GridCell[], meetings: Meeting[]): MeetingBlock[] {
  if (!meetings.length) return [];
  const days = new Map<number, { start: number; end: number }[]>();
  for (const cell of cells) {
    const rows = days.get(cell.day_index) ?? [];
    rows.push({ start: Date.parse(cell.start), end: Date.parse(cell.end) });
    days.set(cell.day_index, rows);
  }

  const blocks: MeetingBlock[] = [];
  for (const meeting of meetings) {
    const start = Date.parse(meeting.start);
    const end = Date.parse(meeting.end);
    for (const [day, rows] of days) {
      const intersects = (row: typeof rows[number]) => row.start < end && row.end > start;
      const firstRow = rows.findIndex(intersects);
      if (firstRow < 0) continue;
      let lastRow = rows.length - 1;
      while (!intersects(rows[lastRow])) lastRow -= 1;
      const first = rows[firstRow];
      const last = rows[lastRow];
      blocks.push({
        meeting, day, firstRow, lastRow,
        insetStart: Math.max(0, start - first.start) / (first.end - first.start),
        insetEnd: Math.max(0, last.end - end) / (last.end - last.start),
      });
    }
  }
  return blocks;
}

/** «Чт 16.10, 16:00–17:00». */
export function meetingLabel(meeting: Meeting, tz: string): string {
  return `${dayLabelIn(meeting.start, tz)}, ${clockIn(meeting.start, tz)}–${clockIn(meeting.end, tz)}`;
}
