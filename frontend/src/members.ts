import type { GridCell, GridMember } from "./types";

export type MemberSummary = {
  counted: number;
  total: number;
  /** Не попали в сетку: нет календарей или доступ потерян. */
  missing: GridMember[];
  /** В сетке, но данные давно не обновлялись. */
  stale: GridMember[];
};

export function memberSummary(members: GridMember[]): MemberSummary {
  const missing = members.filter((member) => member.status === "no_calendars" || member.status === "auth_failed");
  const stale = members.filter((member) => member.status === "stale" || member.status === "partial");
  return { counted: members.length - missing.length, total: members.length, missing, stale };
}

export function groupMembersByAvailability(
  members: GridMember[], cells: Pick<GridCell, "busy_user_ids" | "unverified">[],
): { free: GridMember[]; busy: GridMember[]; withoutData: GridMember[] } {
  const busyIds = new Set(cells.flatMap((cell) => cell.busy_user_ids ?? []));
  const unverifiedIds = new Set(cells.flatMap((cell) => (cell.unverified ?? []).map((member) => member.user_id)));
  const hasDetails = cells.length > 0 && cells.every((cell) => cell.busy_user_ids !== undefined);
  const groups = { free: [] as GridMember[], busy: [] as GridMember[], withoutData: [] as GridMember[] };
  for (const member of members) {
    if (busyIds.has(member.user_id)) groups.busy.push(member);
    else if (!hasDetails || unverifiedIds.has(member.user_id)) groups.withoutData.push(member);
    else groups.free.push(member);
  }
  return groups;
}

export function avatarColorIndex(userId: string): number {
  let hash = 2166136261;
  for (let index = 0; index < userId.length; index += 1) {
    hash = Math.imul(hash ^ userId.charCodeAt(index), 16777619);
  }
  return ((hash ^ (hash >>> 16)) >>> 0) % 16;
}

export function assignAvatarColors(userIds: string[]): Map<string, number> {
  const colors = new Map<string, number>();
  const used = new Set<number>();
  for (const id of [...new Set(userIds)].sort()) {
    if (used.size === 16) used.clear();
    let color = avatarColorIndex(id);
    while (used.has(color)) color = (color + 1) % 16;
    used.add(color);
    colors.set(id, color);
  }
  return colors;
}

/** Проблемные участники наверху, внутри групп порядок сохраняется. */
export function sortMembers(members: GridMember[]): GridMember[] {
  return [...members].sort((left, right) => Number(isFine(left)) - Number(isFine(right)));
}

function isFine(member: GridMember): boolean {
  return member.status === "ok" || member.status === "manual";
}

export function memberNote(member: GridMember, now: number): string {
  if (member.status === "no_calendars") {
    return "не подключил календарь";
  }
  if (member.status === "manual") {
    return "отметил окна вручную";
  }
  if (member.status === "auth_failed") {
    return "доступ к календарю потерян — нужно переподключить";
  }
  if (member.status === "partial") {
    return member.last_synced_at
      ? `Неполные данные · успешный импорт ${agoLabel(member.last_synced_at, now)}`
      : "Данные пока не подтверждены";
  }
  if (!member.last_synced_at) {
    return `${member.calendars} календ. · ещё не обновлялось`;
  }
  const ago = `обновлено ${agoLabel(member.last_synced_at, now)}`;
  return member.status === "stale"
    ? `${member.calendars} календ. · данные устарели, ${ago}`
    : `${member.calendars} календ. · ${ago}`;
}

export function agoLabel(iso: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60000));
  if (minutes < 1) {
    return "только что";
  }
  if (minutes < 60) {
    return `${minutes} мин назад`;
  }
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} ч назад` : `${Math.floor(hours / 24)} дн назад`;
}

export function missingNames(summary: MemberSummary): string {
  return summary.missing.map((member) => member.email).join(", ");
}
