import { ChangeEvent, CSSProperties, FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  cancelMeeting,
  createMeeting,
  deleteConnection,
  ApiError,
  enqueueSync,
  fetchAvailability,
  fetchConnections,
  fetchGrid,
  fetchMeetings,
  fetchSyncJob,
  fetchTeams,
  logout,
  saveAvailability,
  UnauthorizedError,
  UnverifiedAvailabilityError,
} from "../api";
import { paintRect, windowsForSave, windowsToCellSet } from "../availability";
import { cacheKey, clearGridCache, loadCachedGrid, saveCachedGrid } from "../gridCache";
import { agoLabel, assignAvatarColors, groupMembersByAvailability } from "../members";
import { meetingBlocks, meetingCellKeys, meetingLabel } from "../meetings";
import { slotPreview } from "../slots";
import { BROWSER_TZ, clockIn } from "../tz";
import type { AvailabilityWindow, GridCell, GridMember, GridResponse, GridSettings, Meeting, Source, Team, UnverifiedAvailability, User } from "../types";
import { rangeLabel, shiftRange } from "../range";
import { AvailabilityTooltip } from "./AvailabilityTooltip";
import { TeamPanel } from "./TeamPanel";
import { TopBar } from "./TopBar";

export function WeekGrid({ user, onLogout, teamKey }: { user: User; onLogout: () => void; teamKey: string }) {
  const [settings, setSettings] = useState(readSettings);
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamId, setTeamId] = useState<string | null>(() => readStored(teamKey));
  const gridKey = cacheKey(teamId, settings, BROWSER_TZ);
  const [gridState, setGridState] = useState(() => ({
    key: gridKey,
    payload: loadCachedGrid(user.id, gridKey),
  }));
  const grid = gridState.key === gridKey ? gridState.payload : null;
  const [gridTick, setGridTick] = useState(0);
  const [syncTick, setSyncTick] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [hoverTarget, setHoverTarget] = useState<{ index: number; anchor: HTMLButtonElement } | null>(null);
  const hovered = hoverTarget?.index ?? null;
  const tooltipId = useId();
  const hideTimer = useRef<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [meetingList, setMeetingList] = useState<{ teamId: string; items: Meeting[] } | null>(null);
  const meetings = meetingList && meetingList.teamId === teamId ? meetingList.items : [];
  const [meetingListError, setMeetingListError] = useState<string | null>(null);
  const [serverUnverified, setServerUnverified] = useState<UnverifiedAvailability[]>([]);
  const [meetingsTick, setMeetingsTick] = useState(0);
  const [meetingError, setMeetingError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [marking, setMarking] = useState(false);
  const [myFree, setMyFree] = useState<Set<number>>(() => new Set());
  const [myOriginal, setMyOriginal] = useState<AvailabilityWindow[]>([]);
  const [markBusy, setMarkBusy] = useState(false);
  const [markError, setMarkError] = useState<string | null>(null);
  const paint = useRef<{ anchor: number; value: boolean; snapshot: Set<number> } | null>(null);
  const activeGridKey = useRef(gridKey);
  activeGridKey.current = gridKey;
  const { dateFrom, dateTo } = settings;
  const applyGrid = useCallback(
    (payload: GridResponse) => {
      if (activeGridKey.current !== gridKey) return;
      setGridState({ key: gridKey, payload });
      saveCachedGrid(user.id, gridKey, payload);
    },
    [user.id, gridKey],
  );
  const leave = useCallback(() => {
    clearGridCache();
    onLogout();
  }, [onLogout]);

  useEffect(() => {
    writeSettings(settings);
  }, [settings]);

  useEffect(() => {
    fetchTeams()
      .then((items) => {
        setTeams(items);
        setTeamId((current) => (current && items.some((item) => item.id === current) ? current : null));
      })
      .catch(() => setTeams([]));
  }, []);

  useEffect(() => {
    try {
      if (teamId) {
        window.localStorage.setItem(teamKey, teamId);
      } else {
        window.localStorage.removeItem(teamKey);
      }
    } catch {
      // без хранилища выбор команды не запоминается
    }
  }, [teamId, teamKey]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setGridState((current) => current.key === gridKey ? current : {
      key: gridKey, payload: loadCachedGrid(user.id, gridKey),
    });
    setLoading(true);
    fetchGrid(settings, teamId, signal)
      .then((payload) => {
        if (signal.aborted) return;
        applyGrid(payload);
        setError(null);
      })
      .catch((reason: Error) => {
        if (signal.aborted) return;
        setError(reason.message);
        if (reason instanceof UnauthorizedError) leave();
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [settings, teamId, user.id, gridKey, gridTick, applyGrid, leave]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setSyncing(true);
    setSyncError(null);
    syncRange(dateFrom, dateTo, signal, () => setGridTick((tick) => tick + 1))
      .catch((reason: Error) => {
        if (signal.aborted) return;
        setSyncError(reason.message);
        if (reason instanceof UnauthorizedError) leave();
      })
      .finally(() => {
        if (signal.aborted) return;
        setSyncing(false);
        setGridTick((tick) => tick + 1);
      });
    return () => controller.abort();
  }, [dateFrom, dateTo, syncTick, leave]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        setGridTick((tick) => tick + 1);
        setMeetingsTick((tick) => tick + 1);
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!teamId) {
      setMeetingList(null);
      return undefined;
    }
    let cancelled = false;
    setMeetingListError(null);
    fetchMeetings(teamId)
      .then((items) => {
        if (!cancelled) {
          setMeetingList({ teamId, items });
        }
      })
      .catch((reason: Error) => {
        if (!cancelled) setMeetingListError(reason.message);
      });
    return () => {
      cancelled = true;
    };
  }, [teamId, meetingsTick]);

  useEffect(() => {
    // выделение и разметка привязаны к клеткам текущей сетки: при смене настроек сбрасываем
    setMarking(false);
    setMarkBusy(false);
    setSaving(false);
    setSelected([]);
    setHoverTarget(null);
    setMeetingError(null);
    setServerUnverified([]);
  }, [gridKey]);

  useEffect(() => {
    function stopPaint() {
      paint.current = null;
    }
    window.addEventListener("mouseup", stopPaint);
    return () => {
      window.removeEventListener("mouseup", stopPaint);
      if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
    };
  }, []);

  const cellsByKey = useMemo(() => indexCells(grid?.cells ?? []), [grid]);
  const timeKeys = useMemo(() => uniqueClocks(grid?.cells ?? []), [grid]);
  const days = useMemo(() => uniqueDays(grid?.cells ?? []), [grid]);
  const slotLength = grid ? Math.round(grid.slot_minutes / grid.step_minutes) : 1;
  const preview = useMemo(() => {
    if (!grid || marking) {
      return new Set<number>();
    }
    if (hovered !== null) {
      const hoveredSlot = slotPreview(grid.cells, hovered, slotLength);
      if (hoveredSlot.length > 0) {
        return new Set(hoveredSlot);
      }
    }
    return new Set(selected);
  }, [grid, hovered, selected, slotLength, marking]);
  const meetingCells = useMemo(() => meetingCellKeys(grid?.cells ?? [], meetings), [grid, meetings]);
  const tooltip = useMemo(() => {
    if (!grid || marking || hovered === null || meetingCells.has(hovered)) return null;
    const indexes = preview.has(hovered) ? [...preview].sort((a, b) => a - b) : [hovered];
    const cells = indexes.map((index) => grid.cells[index]).filter((cell) => cell !== undefined);
    if (!cells.length) return null;
    return {
      range: `${clockIn(cells[0].start, grid.tz)}–${clockIn(cells[cells.length - 1].end, grid.tz)}`,
      groups: groupMembersByAvailability(grid.members, cells),
    };
  }, [grid, marking, hovered, meetingCells, preview]);
  const calendarMeetings = useMemo(() => meetingBlocks(grid?.cells ?? [], meetings), [grid, meetings]);
  const hasUnverified = grid?.cells.some((cell) => cell.unverified?.length) ?? false;
  const picked = selected.every((index) => grid?.cells[index]) ? selected : [];
  const team = teams.find((item) => item.id === teamId) ?? null;
  const members = grid?.members ?? team?.members;
  const avatarColors = useMemo(() => assignAvatarColors([user.id, ...(members ?? []).map((member) => member.user_id)]),
    [members, user.id]);
  const me = grid?.members.find((member) => member.user_id === user.id) ?? null;

  function refresh() {
    setGridTick((value) => value + 1);
    setSyncTick((value) => value + 1);
    setMeetingsTick((value) => value + 1);
  }

  function startMarking() {
    if (!grid) {
      return;
    }
    setMarkBusy(true);
    setMarkError(null);
    setSelected([]);
    fetchAvailability(settings)
      .then((windows) => {
        if (activeGridKey.current !== gridKey) return;
        setMyOriginal(windows);
        setMyFree(windowsToCellSet(grid.cells, windows));
        setMarking(true);
      })
      .catch((reason: Error) => { if (activeGridKey.current === gridKey) setError(reason.message); })
      .finally(() => { if (activeGridKey.current === gridKey) setMarkBusy(false); });
  }

  function paintCell(index: number, start: boolean) {
    if (!marking || !grid || index < 0) {
      return;
    }
    if (start) {
      paint.current = { anchor: index, value: !myFree.has(index), snapshot: new Set(myFree) };
    }
    const state = paint.current;
    if (!state) {
      return;
    }
    setMyFree(paintRect(grid.cells, state.snapshot, state.anchor, index, state.value));
  }

  function saveMarking() {
    if (!grid) {
      return;
    }
    const end = new Date(`${settings.dateTo}T00:00:00`);
    end.setDate(end.getDate() + 1);
    const range = { start: new Date(`${settings.dateFrom}T00:00:00`).getTime(), end: end.getTime() };
    setMarkBusy(true);
    setMarkError(null);
    saveAvailability(settings, windowsForSave(grid.cells, myOriginal, myFree, range))
      .then(() => fetchGrid(settings, teamId))
      .then((payload) => {
        if (activeGridKey.current !== gridKey) return;
        applyGrid(payload);
        setMarking(false);
      })
      .catch((reason: Error) => { if (activeGridKey.current === gridKey) setMarkError(reason.message); })
      .finally(() => { if (activeGridKey.current === gridKey) setMarkBusy(false); });
  }

  function pickSlot(index: number) {
    if (marking || !grid || index < 0) {
      return;
    }
    const indexes = slotPreview(grid.cells, index, slotLength);
    setMeetingError(null);
    setServerUnverified([]);
    if (indexes.length === 0) {
      setSelected([]);
      return;
    }
    setSelected(indexes);
  }

  function fixMeeting(title: string, allowIncomplete: boolean) {
    if (!grid || !teamId || picked.length === 0) {
      return;
    }
    if (selected.some((item) => meetingCells.has(item))) {
      setMeetingError("Это время уже занято встречей");
      return;
    }
    const first = grid.cells[selected[0]];
    const last = grid.cells[selected[selected.length - 1]];
    setSaving(true);
    createMeeting(teamId, first.start, last.end, title, allowIncomplete)
      .then(() => {
        setMeetingsTick((value) => value + 1);
        if (activeGridKey.current !== gridKey) return;
        setSelected([]);
        setMeetingError(null);
        setServerUnverified([]);
      })
      .catch((reason: Error) => {
        if (activeGridKey.current !== gridKey) return;
        if (reason instanceof UnverifiedAvailabilityError) setServerUnverified(reason.members);
        setMeetingError(reason.message);
      })
      .finally(() => { if (activeGridKey.current === gridKey) setSaving(false); });
  }

  function removeMeeting(meeting: Meeting) {
    if (!window.confirm("Отменить встречу?")) {
      return;
    }
    cancelMeeting(meeting.id)
      .then(() => setMeetingsTick((value) => value + 1))
      .catch((reason: Error) => setError(reason.message));
  }

  const cellIndex = useMemo(() => new Map((grid?.cells ?? []).map((cell, index) => [cell, index])), [grid]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const hasSlots = (grid?.cells ?? []).some((cell) => cell.slot_start);
  const hasCalendar = (grid?.sources.length ?? 0) > 0;

  function keepTooltipOpen() {
    if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
  }

  function closeTooltipSoon() {
    keepTooltipOpen();
    hideTimer.current = window.setTimeout(() => setHoverTarget(null), 120);
  }

  const rowContext: RowContext = {
    cellsByKey,
    cellIndex,
    preview,
    tooltipIndex: tooltip ? hovered : null,
    tooltipId,
    meetingCells,
    canFix: !marking,
    marking,
    mine: myFree,
    selected: selectedSet,
    onHover: (index, anchor) => {
      if (index < 0) return;
      keepTooltipOpen();
      setHoverTarget({ index, anchor });
    },
    onHoverEnd: closeTooltipSoon,
    onPick: pickSlot,
    onPaint: paintCell,
    stepMinutes: settings.stepMinutes,
    tz: grid?.tz ?? BROWSER_TZ,
  };

  return (
    <div className="page workspace">
      <div className="card workspace-shell">
        <TopBar
          user={user}
          teams={teams}
          teamId={teamId}
          avatarColor={avatarColors.get(user.id)}
          onSelect={setTeamId}
          onCreated={(created) => {
            setTeams((items) => [...items, created]);
            setTeamId(created.id);
          }}
          onLogout={() => logout().finally(leave)}
        />
        <div className="layout">
          <section className="calendar-panel" aria-label="Календарь занятости">
            <GridToolbar
              settings={settings}
              onChange={setSettings}
              grid={grid}
              loading={loading}
              syncing={syncing}
              disabled={marking}
              onRefresh={refresh}
            />
            {error && <p className="error" role="alert">{error}</p>}
            {syncError && <p className="warning" role="status">{syncError}</p>}
            {loading && !grid && <p className="calendar-loading" role="status">Загружаем сетку…</p>}
            {marking ? (
              <MarkBar
                busy={markBusy}
                hasCalendar={hasCalendar}
                count={myFree.size}
                error={markError}
                onSave={saveMarking}
                onClear={() => setMyFree(new Set())}
                onCancel={() => {
                  setMarking(false);
                  setMarkError(null);
                }}
              />
            ) : hasUnverified ? (
              <p className="warning">Некоторые данные не подтверждены. Проверить участников можно в карточке слота.</p>
            ) : null}
            {grid && !marking && (
              <p className="grid-legend">
                <span className="legend-free">Свободное окно</span>
                <span className="legend-busy">Занято</span>
                <span className="legend-meeting">Встреча</span>
                {hasUnverified && <span className="legend-unverified">Неполные данные</span>}
              </p>
            )}
            <div className={marking ? "grid-wrap marking" : "grid-wrap"}>
              <div
                className="week-grid"
                style={gridTemplateStyle(days.length, settings.stepMinutes)}
                onMouseLeave={closeTooltipSoon}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setHoverTarget(null);
                    return;
                  }
                  if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
                  const cell = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-grid-position]");
                  if (!cell?.dataset.gridPosition) return;
                  const [day, row] = cell.dataset.gridPosition.split(":").map(Number);
                  const nextDay = day + (event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0);
                  const nextRow = row + (event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0);
                  const next = event.currentTarget.querySelector<HTMLButtonElement>(`[data-grid-position="${nextDay}:${nextRow}"]`);
                  if (!next) return;
                  event.preventDefault();
                  cell.tabIndex = -1;
                  next.tabIndex = 0;
                  next.focus();
                }}
              >
                <div />
                {days.map((day) => (
                  <div key={day.index} className="day-head">
                    <span className="day-head-name">{day.weekday}</span>
                    <span className="day-head-date">{day.label}</span>
                  </div>
                ))}
                {timeKeys.map((clock, row) => renderTimeRow(clock, row, days, rowContext))}
                {tooltip && hoverTarget && (
                  <AvailabilityTooltip id={tooltipId} anchor={hoverTarget.anchor} range={tooltip.range}
                    groups={tooltip.groups} avatarColors={avatarColors} onEnter={keepTooltipOpen} onLeave={closeTooltipSoon} />
                )}
                {!marking && calendarMeetings.map(({ meeting, day, firstRow, lastRow, insetStart, insetEnd }) => {
                  const rows = lastRow - firstRow + 1;
                  const showTitle = rowHeight(settings.stepMinutes) * (rows - insetStart - insetEnd) >= 20;
                  const column = days.findIndex((entry) => entry.index === day) + 2;
                  return (
                    <div
                      key={`${meeting.id}:${day}`}
                      className="calendar-meeting"
                      aria-hidden="true"
                      style={{
                        gridColumn: `${column} / span 1`,
                        gridRow: `${firstRow + 2} / ${lastRow + 3}`,
                        top: `${insetStart * 100 / rows}%`,
                        bottom: `${insetEnd * 100 / rows}%`,
                      }}
                    >
                      {showTitle && <span>{meeting.title || "Встреча"}</span>}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
          <aside className="sidebar">
            {!marking && (
              <SlotCard
                key={`${gridKey}:${picked.join(",")}`}
                grid={grid}
                selected={picked}
                hasSlots={hasSlots}
                team={team}
                saving={saving}
                error={meetingError}
                serverUnverified={serverUnverified}
                onFix={fixMeeting}
                onClose={() => {
                  setSelected([]);
                  setMeetingError(null);
                  setServerUnverified([]);
                }}
              />
            )}
            <MyAvailability
              sources={grid?.sources ?? []}
              me={me}
              loading={loading && !grid}
              marking={marking}
              busy={markBusy || !grid}
              onMark={startMarking}
              onRemove={(source) => removeSource(source, refresh, setError)}
            />
            <TeamPanel key={teamId ?? "solo"}
              team={team}
              members={grid?.members ?? []}
              meetings={meetings}
              error={meetingListError}
              tz={grid?.tz ?? BROWSER_TZ}
              avatarColors={avatarColors}
              onCancelMeeting={removeMeeting}
            />
          </aside>
        </div>
      </div>
    </div>
  );
}

function GridToolbar({
  settings,
  onChange,
  grid,
  loading,
  syncing,
  disabled,
  onRefresh,
}: {
  settings: GridSettings;
  onChange: (value: GridSettings) => void;
  grid: GridResponse | null;
  loading: boolean;
  syncing: boolean;
  disabled: boolean;
  onRefresh: () => void;
}) {
  const [viewOpen, setViewOpen] = useState(false);
  function onFieldChange(event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) {
    applyControl(event, settings, onChange);
  }
  function shift(direction: 1 | -1) {
    onChange({ ...settings, ...shiftRange(settings.dateFrom, settings.dateTo, direction) });
  }
  return (
    <div className="toolbar">
      <div className="toolbar-row">
        <span className="week-nav">
          <button type="button" className="nav-btn" aria-label="Предыдущая неделя" disabled={disabled} onClick={() => shift(-1)}>
            ←
          </button>
          <span className="week-label">{rangeLabel(settings.dateFrom, settings.dateTo)}</span>
          <button type="button" className="nav-btn" aria-label="Следующая неделя" disabled={disabled} onClick={() => shift(1)}>
            →
          </button>
        </span>
        <label className="control control-inline">
          Встреча
          <select name="slotMinutes" value={settings.slotMinutes} disabled={disabled} onChange={onFieldChange}>
            {slotDurationOptions(settings.stepMinutes).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="text-btn" onClick={() => setViewOpen((open) => !open)}>
          ⚙ Вид
        </button>
        <span className="toolbar-fresh">
          <span role="status">
            {grid && `Сетка рассчитана в ${clockIn(grid.generated_at, grid.tz)}`}
            {syncing ? <span className="sync-status">Синхронизация календарей…</span>
              : loading && grid ? " · проверяем обновления…" : ""}
          </span>
          <button type="button" className="text-btn" onClick={onRefresh} disabled={syncing}>
            ⟳ Обновить
          </button>
        </span>
      </div>
      {viewOpen ? (
        <form className="grid-controls" onSubmit={preventSubmit}>
          <label className="control">
            Детализация
            <select name="stepMinutes" value={settings.stepMinutes} disabled={disabled} onChange={onFieldChange}>
              {Constants.STEP_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="control">
            Даты
            <span className="control-pair">
              <input name="dateFrom" type="date" value={settings.dateFrom} disabled={disabled} onChange={onFieldChange} />
              <span className="control-dash">—</span>
              <input name="dateTo" type="date" value={settings.dateTo} disabled={disabled} onChange={onFieldChange} />
            </span>
          </label>
          <label className="control">
            Часы
            <span className="control-pair">
              <input
                name="timeFrom"
                type="time"
                step={Constants.TIME_INPUT_STEP}
                value={settings.timeFrom}
                disabled={disabled}
                onChange={onFieldChange}
              />
              <span className="control-dash">—</span>
              <input
                name="timeTo"
                type="time"
                step={Constants.TIME_INPUT_STEP}
                value={settings.timeTo}
                disabled={disabled}
                onChange={onFieldChange}
              />
            </span>
          </label>
        </form>
      ) : null}
    </div>
  );
}

function slotDurationOptions(stepMinutes: number) {
  return Constants.SLOT_OPTIONS.filter((option) => option.value >= stepMinutes && option.value % stepMinutes === 0);
}

function alignSlotMinutes(stepMinutes: number, slotMinutes: number): number {
  const options = slotDurationOptions(stepMinutes).map((option) => option.value);
  if (options.includes(slotMinutes)) {
    return slotMinutes;
  }
  const next = options.find((value) => value >= slotMinutes);
  return next ?? options[options.length - 1] ?? stepMinutes;
}

function SlotCard({
  grid,
  selected,
  hasSlots,
  team,
  saving,
  error,
  serverUnverified,
  onFix,
  onClose,
}: {
  grid: GridResponse | null;
  selected: number[];
  hasSlots: boolean;
  team: Team | null;
  saving: boolean;
  error: string | null;
  serverUnverified: UnverifiedAvailability[];
  onFix: (title: string, allowIncomplete: boolean) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState("");
  const [confirmed, setConfirmed] = useState("");
  if (!grid || selected.length === 0) {
    return (
      <section className="slot-card">
        <h2 className="slot-card-title">Выбранный слот</h2>
        <p className="muted slot-hint">
          {!grid ? "Здесь появится время выбранной встречи."
            : hasSlots ? "Выберите свободное окно в календаре."
            : grid.total === 0 ? "Подключите календарь или отметьте свободные часы вручную."
            : "Нет свободного окна такой длительности. Измените длительность или неделю."}
        </p>
      </section>
    );
  }
  const first = grid.cells[selected[0]];
  const last = grid.cells[selected[selected.length - 1]];
  const unverified = new Map<string, Set<string>>();
  const cells = selected.map((index) => grid.cells[index]);
  for (const { user_id, reasons } of [...cells.flatMap((cell) => cell.unverified ?? []), ...serverUnverified]) {
    const knownReasons = unverified.get(user_id) ?? new Set<string>();
    for (const reason of reasons) knownReasons.add(reason);
    unverified.set(user_id, knownReasons);
  }
  const knownFree = Math.min(...cells.map((cell) => cell.free_count));
  const confirmationKey = JSON.stringify([...unverified].map(([id, reasons]) => [id, [...reasons].sort()]).sort());
  const allowIncomplete = unverified.size > 0 && confirmed === confirmationKey;
  return (
    <form
      className="slot-card"
      onSubmit={(event) => {
        event.preventDefault();
        onFix(title, allowIncomplete);
      }}
    >
      <div className="slot-card-head">
        <h2 className="slot-card-title">
          {formatCellDay(first)}, {clockIn(first.start, grid.tz)}–{clockIn(last.end, grid.tz)}
        </h2>
        <button type="button" className="source-remove" aria-label="Снять выбор" onClick={onClose}>
          ×
        </button>
      </div>
      <span className="muted">
        Свободны по проверенным данным: {knownFree} из {grid.members.length}
        {team ? "" : " · это только ваша занятость"}
      </span>
      {unverified.size > 0 && (
        <div className="slot-warning">
          <p>Занятость не подтверждена</p>
          <ul>
            {[...unverified].map(([id, reasons]) => (
              <li key={id}>{grid.members.find((member) => member.user_id === id)?.email ?? "Участник команды"}
                {" — "}{[...reasons].map((reason) => availabilityReason[reason] ?? reason).join(", ")}
              </li>
            ))}
          </ul>
          {team && <label className="check-row">
            <input type="checkbox" checked={allowIncomplete} onChange={(event) => setConfirmed(event.target.checked ? confirmationKey : "")} />
            Сохранить встречу с неполными данными
          </label>}
        </div>
      )}
      {team ? (
        <div className="meeting-form">
          <label className="field">
            Название встречи (необязательно)
            <input
              value={title}
              maxLength={200}
              placeholder="Например, планирование"
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <button type="submit" className="primary" disabled={saving || (unverified.size > 0 && !allowIncomplete)}>
            {saving ? "Сохраняем…" : "Зафиксировать встречу"}
          </button>
        </div>
      ) : (
        <span className="muted">Чтобы назначить встречу, выберите команду вверху.</span>
      )}
      {error ? <p className="error" role="alert">{error}</p> : null}
    </form>
  );
}

const availabilityReason: Record<string, string> = {
  no_calendars: "нет источников",
  not_synced: "первый импорт не завершён",
  outside_coverage: "даты ещё не загружены",
  stale: "данные старше 15 минут",
  access_lost: "доступ к календарю потерян",
  sync_failed: "ошибка обновления",
  manual_unmarked: "день не размечен",
};

function formatCellDay(cell: GridCell): string {
  const parts = cell.day.split("-");
  return `${Constants.DAY_LABELS[weekdayIndex(cell.day)]} ${Number(parts[2])}.${Number(parts[1])}`;
}

function preventSubmit(event: FormEvent) {
  event.preventDefault();
}

function applyControl(
  event: ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  settings: GridSettings,
  onChange: (value: GridSettings) => void,
) {
  onChange(nextSettings(settings, event.target.name, event.target.value));
}

function nextSettings(settings: GridSettings, name: string, raw: string): GridSettings {
  const next = { ...settings };
  if (name === "stepMinutes") {
    next.stepMinutes = Number(raw);
    next.slotMinutes = alignSlotMinutes(next.stepMinutes, next.slotMinutes);
  }
  if (name === "slotMinutes") {
    next.slotMinutes = alignSlotMinutes(next.stepMinutes, Number(raw));
  }
  if (name === "dateFrom") {
    next.dateFrom = raw;
  }
  if (name === "dateTo") {
    next.dateTo = raw;
  }
  if (name === "timeFrom") {
    next.timeFrom = raw;
  }
  if (name === "timeTo") {
    next.timeTo = raw;
  }
  return clampDates(next);
}

function clampDates(settings: GridSettings): GridSettings {
  const next = { ...settings };
  if (next.dateFrom > next.dateTo) {
    next.dateTo = next.dateFrom;
  }
  const from = parseIsoDate(next.dateFrom);
  const to = parseIsoDate(next.dateTo);
  const limit = new Date(from);
  limit.setDate(limit.getDate() + Constants.MAX_RANGE_DAYS - 1);
  if (to > limit) {
    next.dateTo = isoDate(limit);
  }
  return next;
}

type RowContext = {
  cellsByKey: Map<string, GridCell>;
  cellIndex: Map<GridCell, number>;
  preview: Set<number>;
  tooltipIndex: number | null;
  tooltipId: string;
  meetingCells: Map<number, Meeting>;
  canFix: boolean;
  marking: boolean;
  mine: Set<number>;
  selected: Set<number>;
  onHover: (index: number, anchor: HTMLButtonElement) => void;
  onHoverEnd: () => void;
  onPick: (index: number) => void;
  onPaint: (index: number, start: boolean) => void;
  stepMinutes: number;
  tz: string;
};

function MarkBar({
  busy,
  hasCalendar,
  count,
  error,
  onSave,
  onClear,
  onCancel,
}: {
  busy: boolean;
  hasCalendar: boolean;
  count: number;
  error: string | null;
  onSave: () => void;
  onClear: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="mark-bar">
      <p className="mark-hint">
        <strong>Мои свободные окна.</strong> Нажмите на клетку или выделите прямоугольник мышью. В днях, где отмечено
        хоть что-то, остальное время считается занятым; дни без отметок команда не учитывает.
      </p>
      {hasCalendar ? (
        <p className="warning">У вас подключён календарь — сетка считается по нему, ручные окна не учитываются.</p>
      ) : null}
      <span className="slot-card-actions">
        <button type="button" className="primary" disabled={busy} onClick={onSave}>
          {busy ? "Сохраняем…" : `Сохранить (${count})`}
        </button>
        <button type="button" className="text-btn" disabled={busy} onClick={onClear}>
          Очистить
        </button>
        <button type="button" className="text-btn" disabled={busy} onClick={onCancel}>
          Отмена
        </button>
      </span>
      {error ? <p className="error">{error}</p> : null}
    </div>
  );
}

function MyAvailability({
  sources,
  me,
  loading,
  marking,
  busy,
  onMark,
  onRemove,
}: {
  sources: Source[];
  me: GridMember | null;
  loading: boolean;
  marking: boolean;
  busy: boolean;
  onMark: () => void;
  onRemove: (source: Source) => void;
}) {
  const manual = me?.status === "manual";
  const unknown = sources.length === 0 && !manual;
  return (
    <section className={unknown ? "panel-block panel-attention" : "panel-block"}>
      <h2 className="panel-title">Моя занятость</h2>
      {loading ? <p className="muted">Загрузка…</p> : null}
      {sources.length > 0 ? <SourceList sources={sources} onRemove={onRemove} /> : null}
      {manual ? <p className="source-meta manual-note">Окна отмечены вручную</p> : null}
      {unknown && !loading ? (
        <p className="muted empty-note">
          Сервис пока не знает, когда вы свободны. Подключите календарь или отметьте окна вручную.
        </p>
      ) : null}
      <div className="panel-actions">
        <Link className="secondary" to="/connect">
          + Календарь
        </Link>
        <button type="button" className="secondary" disabled={busy || marking} onClick={onMark}>
          ✎ Окна вручную
        </button>
      </div>
      {sources.length > 0 ? <p className="source-meta">Календарь главнее ручных окон.</p> : null}
    </section>
  );
}

function renderTimeRow(clock: string, row: number, days: DayHeader[], context: RowContext) {
  return (
    <div key={clock} className="contents-row">
      <div className="hour-label" style={rowItemStyle(context.stepMinutes)}>
        {formatClockLabel(clock, context.stepMinutes)}
      </div>
      {days.map((day) => {
        const cell = context.cellsByKey.get(cellKey(day.index, clock));
        return renderCell(day.index, clock, row, cell, cell ? context.cellIndex.get(cell) ?? -1 : -1, context);
      })}
    </div>
  );
}

function renderCell(dayIndex: number, clock: string, row: number, cell: GridCell | undefined, index: number, context: RowContext) {
  const meeting = context.marking ? undefined : context.meetingCells.get(index);
  const kind = context.marking || meeting ? null : slotKind(cell, index, context.preview);
  const classes = ["cell"];
  const unverified = !context.marking && !!cell?.unverified?.length;
  const tip = meeting
    ? `Встреча: ${meeting.title || "без названия"}\n${meetingLabel(meeting, context.tz)}`
    : "";
  if (meeting) classes.push("cell-booked");
  if (unverified) classes.push("cell-unverified");
  if (kind === "active") {
    classes.push("in-slot");
    if (context.canFix) {
      classes.push("pickable");
    }
  } else if (kind === "alt") {
    classes.push("in-slot-alt");
  }
  if (!meeting && context.selected.has(index)) {
    classes.push("selected");
  }
  if (context.marking) {
    classes.push("markable");
    if (context.mine.has(index)) {
      classes.push("mine");
    }
  }
  return (
    <button
      type="button"
      key={`${dayIndex}-${clock}`}
      data-grid-position={`${dayIndex}:${row}`}
      tabIndex={index === 0 ? 0 : -1}
      aria-label={cell ? `${formatCellDay(cell)}, ${clock}. ${context.marking
        ? (context.mine.has(index) ? "Отмечено свободным" : "Отметить свободным")
        : tip || "Занятость участников"}` : "Нет данных"}
      aria-describedby={context.tooltipIndex === index ? context.tooltipId : undefined}
      aria-pressed={context.marking ? context.mine.has(index) : context.selected.has(index)}
      onFocus={(event) => context.onHover(index, event.currentTarget)}
      onBlur={context.onHoverEnd}
      className={classes.join(" ")}
      style={
        context.marking
          ? { ...rowItemStyle(context.stepMinutes), backgroundColor: "var(--grid-base)" }
          : cellFillStyle(cell, kind, context.stepMinutes)
      }
      onMouseEnter={(event) => {
        context.onHover(index, event.currentTarget);
        context.onPaint(index, false);
      }}
      onMouseDown={(event) => {
        if (context.marking) {
          event.preventDefault();
          context.onPaint(index, true);
        }
      }}
      onClick={(event) => {
        if (context.marking && event.detail === 0) context.onPaint(index, true);
        else if (!context.marking) context.onPick(index);
      }}
    >
      {unverified && <span className="cell-unverified-mark" aria-hidden="true">!</span>}
      {meeting && (
        <span className="cell-tip" aria-hidden="true">{tip}</span>
      )}
    </button>
  );
}

function SourceList({ sources, onRemove }: { sources: Source[]; onRemove: (source: Source) => void }) {
  if (sources.length === 0) {
    return (
      <p className="muted empty-note">
        Подключите Google, Яндекс или Apple — на сетке появятся свободные часы
      </p>
    );
  }
  return (
    <ul className="source-list">
      {sources.map((source) => (
        <li key={source.id} className="source-item">
          <span className={`status-mark status-${source.status}`} />
          <span className="source-text" title={source.last_error ?? undefined}>
            <span className="source-name">{source.name}</span>
            <span className="source-meta">
              {providerLabel(source.provider)} · {statusLabel(source)}
              {source.last_synced_at && ` · импорт ${agoLabel(source.last_synced_at, Date.now())}`}
            </span>
          </span>
          <button
            type="button"
            className="source-remove"
            title="Отключить подключение"
            aria-label={`Отключить: ${source.name}`}
            onClick={() => onRemove(source)}
          >
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}

function statusLabel(source: Source): string {
  if (source.status === "auth_failed" && source.provider === "link") {
    return "ссылка недоступна";
  }
  return Constants.STATUS_LABELS[source.status] ?? source.status;
}

function removeSource(source: Source, reload: () => void, setError: (value: string | null) => void) {
  const what = source.provider === "link" ? "эту ссылку" : "подключение и все его календари";
  if (!window.confirm(`Отключить ${what}?`)) {
    return;
  }
  deleteConnection(source.connection_id)
    .then(reload)
    .catch((reason: Error) => setError(reason.message));
}

async function syncRange(dateFrom: string, dateTo: string, signal: AbortSignal, onProgress: () => void) {
  const connections = await fetchConnections(signal);
  const attempts = await Promise.allSettled(connections
    .filter((connection) => connection.collections.some((calendar) => calendar.selected))
    .map(async (connection) => {
      const job = await enqueueSync(connection.id, dateFrom, dateTo, signal);
      let delay = 500;
      while (!signal.aborted) {
        try {
          const state = await fetchSyncJob(connection.id, job.job_id, signal);
          if (state.status === "succeeded" || state.status === "failed") {
            if (!signal.aborted) onProgress();
            if (state.status === "succeeded") return;
            throw new ApiError("Календарь не обновился. Проверьте его подключение.", 422);
          }
        } catch (reason) {
          if (signal.aborted || reason instanceof UnauthorizedError) throw reason;
          if (reason instanceof ApiError && reason.status < 500 && reason.status !== 429) throw reason;
        }
        await new Promise<void>((resolve) => window.setTimeout(resolve, delay));
        delay = Math.min(delay * 2, 2000);
      }
    }));
  const failure = attempts.find((attempt) => attempt.status === "rejected");
  if (failure?.status === "rejected") throw failure.reason;
}

function isoDate(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseIsoDate(value: string): Date {
  return new Date(`${value}T00:00:00`);
}

function indexCells(cells: GridCell[]): Map<string, GridCell> {
  const map = new Map<string, GridCell>();
  cells.forEach((cell) => {
    map.set(cellKey(cell.day_index, cellClock(cell)), cell);
  });
  return map;
}

function uniqueClocks(cells: GridCell[]): string[] {
  const seen = new Set<string>();
  const clocks: string[] = [];
  cells.forEach((cell) => {
    const clock = cellClock(cell);
    if (!seen.has(clock)) {
      seen.add(clock);
      clocks.push(clock);
    }
  });
  return clocks;
}

type DayHeader = {
  index: number;
  weekday: string;
  label: string;
};

function uniqueDays(cells: GridCell[]): DayHeader[] {
  const seen = new Set<number>();
  const days: DayHeader[] = [];
  cells.forEach((cell) => {
    if (seen.has(cell.day_index)) {
      return;
    }
    seen.add(cell.day_index);
    days.push(dayHeader(cell));
  });
  return days;
}

function dayHeader(cell: GridCell): DayHeader {
  const parts = cell.day.split("-");
  return {
    index: cell.day_index,
    weekday: Constants.DAY_LABELS[weekdayIndex(cell.day)],
    label: `${Number(parts[2])}.${Number(parts[1])}`,
  };
}

function weekdayIndex(isoDay: string): number {
  const jsDay = new Date(`${isoDay}T12:00:00`).getDay();
  return (jsDay + 6) % 7;
}

function cellClock(cell: GridCell): string {
  return formatClock(cell.hour, cell.minute);
}

function formatClock(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function cellKey(dayIndex: number, clock: string): string {
  return `${dayIndex}-${clock}`;
}

function formatClockLabel(clock: string, stepMinutes: number): string {
  const minute = Number(clock.slice(3, 5));
  if (minute === 0) {
    return `${Number(clock.slice(0, 2))}:00`;
  }
  if (stepMinutes >= Constants.LABEL_STEP_MINUTES) {
    return clock;
  }
  return "";
}

function providerLabel(provider: string): string {
  if (provider === "google") {
    return "Google";
  }
  if (provider === "yandex") {
    return "Яндекс";
  }
  if (provider === "link") {
    return "Ссылка";
  }
  return "Apple";
}

function gridTemplateStyle(dayCount: number, stepMinutes: number): CSSProperties {
  const columns = Math.max(dayCount, 1);
  const height = rowHeight(stepMinutes);
  return {
    gridTemplateColumns: `52px repeat(${columns}, 1fr)`,
    minWidth: 52 + columns * 78,
    gridTemplateRows: "auto",
    gridAutoRows: `${height}px`,
  };
}

function rowHeight(stepMinutes: number): number {
  return Math.max(
    Constants.CELL_MIN_HEIGHT,
    Math.round((stepMinutes / Constants.DEFAULT_STEP_MINUTES) * Constants.HOUR_CELL_HEIGHT),
  );
}

function rowItemStyle(stepMinutes: number): CSSProperties {
  const height = rowHeight(stepMinutes);
  return { height, minHeight: 0 };
}

function cellFillStyle(
  cell: GridCell | undefined,
  kind: "active" | "alt" | null,
  stepMinutes: number,
): CSSProperties {
  const busyRatio = cell?.total ? (cell.total - cell.free_count) / cell.total : 0;
  let fill = `color-mix(in srgb, var(--grid-busy) ${Math.round(busyRatio * 100)}%, var(--grid-base))`;
  if (kind) fill = kind === "active" ? "var(--grid-active)" : "var(--grid-free)";
  return { ...rowItemStyle(stepMinutes), backgroundColor: fill };
}

function slotKind(cell: GridCell | undefined, index: number, preview: Set<number>): "active" | "alt" | null {
  if (!cell) {
    return null;
  }
  if (preview.has(index)) {
    return "active";
  }
  return cell.in_slot ? "alt" : null;
}

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function defaultSettings(): GridSettings {
  const from = new Date();
  const to = new Date();
  to.setDate(from.getDate() + Constants.DEFAULT_RANGE_DAYS - 1);
  return {
    stepMinutes: 60,
    slotMinutes: 60,
    dateFrom: isoDate(from),
    dateTo: isoDate(to),
    timeFrom: "09:00",
    timeTo: "21:00",
  };
}

function readSettings(): GridSettings {
  const fallback = defaultSettings();
  try {
    const raw = window.localStorage.getItem(Constants.SETTINGS_KEY);
    if (!raw) {
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<GridSettings>;
    if (parsed.dateTo && parsed.dateTo < fallback.dateFrom) {
      // сохранённый диапазон целиком в прошлом — открываем с сегодняшнего дня
      parsed.dateFrom = fallback.dateFrom;
      parsed.dateTo = fallback.dateTo;
    }
    return clampDates({
      stepMinutes: parsed.stepMinutes ?? fallback.stepMinutes,
      slotMinutes: alignSlotMinutes(parsed.stepMinutes ?? fallback.stepMinutes, parsed.slotMinutes ?? fallback.slotMinutes),
      dateFrom: parsed.dateFrom ?? fallback.dateFrom,
      dateTo: parsed.dateTo ?? fallback.dateTo,
      timeFrom: parsed.timeFrom ?? fallback.timeFrom,
      timeTo: parsed.timeTo ?? fallback.timeTo,
    });
  } catch {
    return fallback;
  }
}

function writeSettings(settings: GridSettings) {
  window.localStorage.setItem(Constants.SETTINGS_KEY, JSON.stringify(settings));
}

class Constants {
  static readonly DAY_LABELS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
  static readonly STATUS_LABELS: Record<string, string> = {
    active: "ок",
    pending: "ожидает",
    syncing: "обновляется",
    auth_failed: "ошибка входа",
    sync_failed: "ошибка обновления",
  };
  static readonly STEP_OPTIONS = [
    { value: 15, label: "15 минут" },
    { value: 30, label: "30 минут" },
    { value: 45, label: "45 минут" },
    { value: 60, label: "1 час" },
    { value: 90, label: "1,5 часа" },
    { value: 120, label: "2 часа" },
  ];
  static readonly SLOT_OPTIONS = [
    { value: 15, label: "15 минут" },
    { value: 30, label: "30 минут" },
    { value: 45, label: "45 минут" },
    { value: 60, label: "1 час" },
    { value: 90, label: "1,5 часа" },
    { value: 120, label: "2 часа" },
    { value: 180, label: "3 часа" },
  ];
  static readonly SETTINGS_KEY = "slot-grid-settings";
  static readonly TIME_INPUT_STEP = 900;
  static readonly LABEL_STEP_MINUTES = 45;
  static readonly DEFAULT_STEP_MINUTES = 60;
  static readonly DEFAULT_RANGE_DAYS = 7;
  static readonly MAX_RANGE_DAYS = 14;
  static readonly HOUR_CELL_HEIGHT = 44;
  static readonly CELL_MIN_HEIGHT = 22;
}
