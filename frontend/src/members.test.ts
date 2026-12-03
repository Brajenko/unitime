import { describe, expect, it } from "vitest";
import { agoLabel, assignAvatarColors, avatarColorIndex, groupMembersByAvailability, memberNote, memberSummary, missingNames, sortMembers } from "./members";
import type { GridMember, MemberStatus } from "./types";

const NOW = Date.parse("2026-12-01T12:00:00Z");

function member(email: string, status: MemberStatus, extra: Partial<GridMember> = {}): GridMember {
  return {
    user_id: email,
    email,
    calendars: status === "no_calendars" || status === "auth_failed" ? 0 : 1,
    last_synced_at: "2026-12-01T11:55:00Z",
    in_overlay: status === "ok" || status === "stale" || status === "manual",
    status,
    ...extra,
  };
}

describe("memberSummary", () => {
  it("считает учтённых и собирает отсутствующих", () => {
    const summary = memberSummary([
      member("a@x", "ok"),
      member("b@x", "no_calendars"),
      member("c@x", "auth_failed"),
      member("d@x", "stale"),
    ]);
    expect(summary.total).toBe(4);
    expect(summary.counted).toBe(2);
    expect(summary.missing.map((item) => item.email)).toEqual(["b@x", "c@x"]);
    expect(summary.stale.map((item) => item.email)).toEqual(["d@x"]);
    expect(missingNames(summary)).toBe("b@x, c@x");
  });

  it("все подключены — отсутствующих нет", () => {
    const summary = memberSummary([member("a@x", "ok"), member("b@x", "ok")]);
    expect(summary).toMatchObject({ counted: 2, total: 2, missing: [], stale: [] });
  });

  it("пустой список не падает", () => {
    expect(memberSummary([])).toEqual({ counted: 0, total: 0, missing: [], stale: [] });
  });
});

describe("sortMembers", () => {
  it("проблемные наверху, порядок внутри групп сохраняется", () => {
    const sorted = sortMembers([member("a@x", "ok"), member("b@x", "no_calendars"), member("c@x", "ok"), member("d@x", "stale")]);
    expect(sorted.map((item) => item.email)).toEqual(["b@x", "d@x", "a@x", "c@x"]);
  });
});

describe("memberNote", () => {
  it("подписи по статусам", () => {
    expect(memberNote(member("a@x", "no_calendars"), NOW)).toBe("не подключил календарь");
    expect(memberNote(member("a@x", "auth_failed"), NOW)).toContain("переподключить");
    expect(memberNote(member("a@x", "ok"), NOW)).toBe("1 календ. · обновлено 5 мин назад");
    expect(memberNote(member("a@x", "stale", { last_synced_at: "2026-12-01T09:00:00Z" }), NOW)).toBe(
      "1 календ. · данные устарели, обновлено 3 ч назад",
    );
    expect(memberNote(member("a@x", "stale", { last_synced_at: null }), NOW)).toBe("1 календ. · ещё не обновлялось");
  });

});

describe("ручной режим", () => {
  it("manual учтён, не проблемный и подписан", () => {
    const manual = member("m@x", "manual", { calendars: 0, last_synced_at: null });
    const summary = memberSummary([manual, member("b@x", "no_calendars")]);
    expect(summary.counted).toBe(1);
    expect(summary.missing.map((item) => item.email)).toEqual(["b@x"]);
    expect(memberNote(manual, NOW)).toBe("отметил окна вручную");
    expect(sortMembers([manual, member("b@x", "no_calendars")]).map((item) => item.email)).toEqual(["b@x", "m@x"]);
  });
});

it("распределяет участников по всему интервалу, где известная занятость имеет приоритет", () => {
  const free = member("free@x", "manual");
  const busy = member("busy@x", "partial");
  const unknown = member("unknown@x", "ok");
  const people = [free, busy, unknown];
  const first = { busy_user_ids: [], unverified: [{ user_id: "busy@x", reasons: ["access_lost"] }] };
  const second = { busy_user_ids: ["busy@x"], unverified: [{ user_id: "unknown@x", reasons: ["outside_coverage"] }] };
  expect(groupMembersByAvailability(people, [first, second])).toEqual({
    free: [free], busy: [busy], withoutData: [unknown],
  });
  expect(groupMembersByAvailability(people, [{}]).withoutData).toEqual(people);
});

it("стабильно назначает цвета из шестнадцати оттенков", () => {
  const ids = Array.from({ length: 64 }, (_, index) => `user-${index}`);
  const colors = ids.map(avatarColorIndex);
  expect(ids.map(avatarColorIndex)).toEqual(colors);
  expect(new Set(colors).size).toBe(16);
  const team = ids.slice(0, 16);
  const assigned = assignAvatarColors(team);
  expect(new Set(assigned.values()).size).toBe(16);
  expect(assignAvatarColors([...team].reverse())).toEqual(assigned);
  expect(assignAvatarColors(ids).size).toBe(ids.length);
});

describe("agoLabel", () => {
  it("минуты, часы, дни", () => {
    expect(agoLabel("2026-12-01T12:00:00Z", NOW)).toBe("только что");
    expect(agoLabel("2026-11-30T12:00:00Z", NOW)).toBe("1 дн назад");
    expect(agoLabel("2026-12-01T12:30:00Z", NOW)).toBe("только что");
  });
});
