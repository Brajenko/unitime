import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, useSearchParams } from "react-router-dom";
import "./design-preview.css";

type Theme = "indigo" | "mint" | "clay";
type IconName = "calendar" | "people" | "arrow" | "chevron" | "plus" | "check" | "clock" | "link" | "refresh" | "edit" | "close" | "warning" | "external";
type Selection = { day: number; step: number };
type DemoMeeting = Selection & { id: number; duration: number; title: string; week: number };

const THEMES: { id: Theme; title: string; note: string }[] = [
  { id: "indigo", title: "Индиго", note: "Ясный ритм, выразительный акцент" },
  { id: "mint", title: "Графит и мята", note: "Больше воздуха, команда на первом месте" },
  { id: "clay", title: "Тёплый день", note: "Мягкий свет, спокойная типографика" },
];
const DAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const HOURS = Array.from({ length: 22 }, (_, i) => i);
const SHARED_HOURS = [[14, 15, 16], [11, 12], [15, 16], [10, 11], [14, 15], [12, 13], [15, 16]];
const PEOPLE = [
  { name: "Владимир", initials: "ВМ", source: "Вы, окна вручную", color: "lilac" },
  { name: "Анна", initials: "АК", source: "Google Calendar", color: "peach" },
  { name: "Иван", initials: "ИС", source: "Яндекс Календарь", color: "sage" },
  { name: "Мария", initials: "МП", source: "Окна вручную", color: "blue" },
];

function Icon({ name, size = 18, className = "" }: { name: IconName; size?: number; className?: string }) {
  const paths: Record<IconName, string> = {
    calendar: "M8 3v4m8-4v4M4 10h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm3 9h2m4 0h2m-8 3h2",
    people: "M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M15 3.13a4 4 0 0 1 0 7.75M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
    arrow: "M5 12h14m-5-5 5 5-5 5",
    chevron: "m9 6 6 6-6 6",
    plus: "M12 5v14M5 12h14",
    check: "m5 12 4 4L19 6",
    clock: "M12 8v4l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
    link: "M10 13a5 5 0 0 0 7 .1l3-3a5 5 0 0 0-7-7l-2 2m3 6a5 5 0 0 0-7-.1l-3 3a5 5 0 0 0 7 7l2-2",
    refresh: "M20 7v5h-5M4 17v-5h5m-4.1-3a7.5 7.5 0 0 1 12.4-4.4L20 7M4 17l2.7 2.4A7.5 7.5 0 0 0 19.1 15",
    edit: "m16 3 5 5M4 20l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L5 15l-1 5Z",
    close: "m6 6 12 12M6 18 18 6",
    warning: "M12 8v5m0 4h.01M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3l8-14Z",
    external: "M14 3h7v7m0-7L10 14m0-10H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-5",
  };
  return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

function Mark({ small = false }: { small?: boolean }) {
  return <svg className="u-mark" width={small ? 24 : 34} height={small ? 24 : 34} viewBox="0 0 40 40" fill="none" aria-hidden="true"><path d="M8 8v15a10 10 0 0 0 20 0V8" stroke="currentColor" strokeWidth="7" strokeLinecap="round" /><path d="M20 8v15a10 10 0 0 0 10 10" stroke="currentColor" strokeWidth="7" strokeLinecap="round" opacity=".38" /></svg>;
}

function clock(step: number) {
  const minutes = 9 * 60 + step * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function dayDate(day: number, week: number) {
  return new Date(Date.UTC(2026, 11, 7 + day + week * 7));
}

function dateLabel(day: number, week: number) {
  return dayDate(day, week).toLocaleDateString("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" });
}

function weekLabel(week: number) {
  const first = dayDate(0, week);
  const last = dayDate(6, week);
  return first.getUTCMonth() === last.getUTCMonth()
    ? `${first.getUTCDate()}–${dateLabel(6, week)}`
    : `${dateLabel(0, week)} – ${dateLabel(6, week)}`;
}

function freeCount(day: number, step: number, week: number, total: number) {
  const hour = 9 + Math.floor(step / 2);
  const shared = SHARED_HOURS[(day + ((week % 7) + 7) % 7) % 7];
  return shared.includes(hour) ? total : Math.min(total - 1, (hour + day * 2) % 4);
}

export default function DesignPreview() {
  const [params, setParams] = useSearchParams();
  const rawTheme = params.get("theme");
  const theme: Theme = rawTheme === "mint" || rawTheme === "clay" ? rawTheme : "indigo";
  const [week, setWeek] = useState(0);
  const [duration, setDuration] = useState(60);
  const [selection, setSelection] = useState<Selection | null>({ day: 2, step: 12 });
  const [title, setTitle] = useState("Обсуждение проекта");
  const [meetings, setMeetings] = useState<DemoMeeting[]>([{ id: 1, day: 1, step: 4, duration: 60, title: "Командный синк", week: 0 }]);
  const [allReady, setAllReady] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [marking, setMarking] = useState(false);
  const [marked, setMarked] = useState<Set<string>>(() => new Set(["0:10", "0:11", "2:12", "2:13", "4:10", "4:11"]));
  const [activeView, setActiveView] = useState<"calendar" | "meetings">("calendar");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [updated, setUpdated] = useState("12:42");
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const selectionRef = useRef<HTMLElement>(null);
  const total = allReady ? 4 : 3;
  const visibleMeetings = meetings.filter((meeting) => meeting.week === week);
  const currentTheme = THEMES.find((entry) => entry.id === theme)!;
  const meetingAt = (day: number, step: number) => visibleMeetings.find((meeting) => meeting.day === day && step >= meeting.step && step < meeting.step + meeting.duration / 30);

  useEffect(() => {
    const previous = document.title;
    document.title = "Unitime — варианты дизайна";
    return () => { document.title = previous; clearTimeout(noticeTimer.current); clearTimeout(refreshTimer.current); };
  }, []);

  function notify(message: string) {
    clearTimeout(noticeTimer.current);
    setNotice(message);
    noticeTimer.current = setTimeout(() => setNotice(""), 4500);
  }

  function canSelect(day: number, step: number) {
    return step + duration / 30 <= HOURS.length && Array.from({ length: duration / 30 }, (_, offset) => step + offset).every((part) => freeCount(day, part, week, total) === total && !meetingAt(day, part));
  }

  function pick(day: number, step: number) {
    if (marking) {
      setMarked((previous) => {
        const next = new Set(previous);
        const key = `${day}:${step}`;
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
      });
      return;
    }
    if (!canSelect(day, step)) return;
    setSelection({ day, step });
    setConfirmed(false);
    if (window.matchMedia("(max-width: 760px)").matches) selectionRef.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "nearest" });
  }

  function fixMeeting() {
    if (!selection || !canSelect(selection.day, selection.step) || (!allReady && !confirmed)) return;
    setMeetings((previous) => [...previous, { ...selection, id: Date.now(), duration, title: title.trim() || "Встреча команды", week }]);
    setSelection(null);
    notify("Встреча сохранена в демомакете. Она появилась на сетке и в списке.");
  }

  function shiftWeek(delta: number) {
    setWeek((previous) => previous + delta);
    setSelection(null);
    setConfirmed(false);
  }

  function refresh() {
    setRefreshing(true);
    refreshTimer.current = setTimeout(() => {
      setUpdated(new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }));
      setRefreshing(false);
      notify("Демонстрационные данные обновлены.");
    }, 750);
  }

  return (
    <div className={`unitime-preview u-theme-${theme}`}>
      <div className="u-studio-bar">
        <div className="u-studio-caption"><span className="u-studio-dot" /> Дизайн-студия <strong>Unitime</strong></div>
        <div className="u-theme-switch" role="group" aria-label="Вариант дизайна">
          {THEMES.map((entry) => <button key={entry.id} type="button" className={entry.id === theme ? "is-active" : ""} aria-pressed={entry.id === theme} onClick={() => setParams({ theme: entry.id }, { replace: true })}><span className={`u-theme-dot u-theme-dot-${entry.id}`} />{entry.title}</button>)}
        </div>
        <span className="u-studio-note">Интерактивный макет</span>
      </div>

      <div className="u-app-shell">
        <header className="u-header">
          <a className="u-brand" href="#" onClick={(event) => { event.preventDefault(); setActiveView("calendar"); }} aria-label="Unitime, расписание"><Mark /><span>unitime<span className="u-brand-period">.</span></span></a>
          <nav className="u-main-nav" aria-label="Разделы макета">
            <button type="button" className={activeView === "calendar" ? "is-active" : ""} onClick={() => setActiveView("calendar")}><Icon name="calendar" />Расписание</button>
            <button type="button" className={activeView === "meetings" ? "is-active" : ""} onClick={() => setActiveView("meetings")}><Icon name="people" />Встречи<span className="u-nav-count">{meetings.length}</span></button>
          </nav>
          <div className="u-header-right"><span className="u-workspace-name">Личное пространство</span><span className="u-avatar u-avatar-lilac u-my-avatar" title="Демонстрационный профиль Владимира">ВМ</span></div>
        </header>

        <main className="u-main">
          <div className="u-heading-row">
            <div><h1>{activeView === "calendar" ? "Ваша команда. Одно время." : "Встречи, о которых договорились."}</h1><p>Меньше переписок — больше времени вместе.</p></div>
            <div className="u-invite-wrap"><button className="u-button u-button-primary" type="button" onClick={() => setInviteOpen(!inviteOpen)} aria-expanded={inviteOpen}><Icon name="plus" />Пригласить в команду</button>
              {inviteOpen && <div className="u-invite-popover"><strong>Соберём всех здесь</strong><p>Демонстрационная ссылка-приглашение</p><code>unitime.demo/join/team</code><button type="button" className="u-button u-button-secondary" onClick={async () => { try { await navigator.clipboard.writeText("https://unitime.demo/join/team"); notify("Демонстрационная ссылка скопирована. Она не ведёт в рабочую команду."); } catch { notify("Выделите ссылку выше и скопируйте вручную."); } }}><Icon name="link" />Скопировать ссылку</button></div>}
            </div>
          </div>

          <div className="u-workspace">
            <section className="u-calendar-panel" aria-label={activeView === "calendar" ? "Недельная сетка команды" : "Список встреч"}>
              <div className="u-calendar-toolbar">
                <div className="u-week-control"><button type="button" className="u-icon-button" aria-label="Предыдущая неделя" onClick={() => shiftWeek(-1)}><Icon name="chevron" className="u-reverse" /></button><h2>{weekLabel(week)}</h2><button type="button" className="u-icon-button" aria-label="Следующая неделя" onClick={() => shiftWeek(1)}><Icon name="chevron" /></button>{week !== 0 && <button className="u-text-button" type="button" onClick={() => { setWeek(0); setSelection(null); }}>К демонеделе</button>}</div>
                <label className="u-duration"><Icon name="clock" /><select aria-label="Длительность встречи" value={duration} onChange={(event) => { setDuration(Number(event.target.value)); setSelection(null); }}><option value={30}>30 минут</option><option value={60}>1 час</option><option value={90}>1,5 часа</option></select></label>
              </div>

              {marking && <div className="u-marking-bar"><span><Icon name="edit" />Отметьте своё свободное время</span><button type="button" className="u-button u-button-primary" onClick={() => { setMarking(false); notify("Разметка сохранена в демомакете. Серверные данные не изменялись."); }}>Готово<Icon name="check" /></button></div>}
              {!allReady && !marking && <div className="u-grid-warning"><Icon name="warning" size={16} /><span>Занятость Марии пока неизвестна. Окна рассчитаны по {total} участникам.</span></div>}

              {activeView === "calendar" ? <div className="u-grid-scroll"><div className={`u-calendar-grid ${marking ? "is-marking" : ""}`} style={{ "--u-rows": HOURS.length } as CSSProperties}>
                <div className="u-timezone">МСК<small>UTC+3</small></div>
                {DAYS.map((day, index) => <div key={day} className={`u-day-heading ${index === 2 ? "is-highlighted" : ""} ${index > 4 ? "is-weekend" : ""}`}><span>{day}</span><strong>{dayDate(index, week).getUTCDate()}</strong></div>)}
                {HOURS.map((step) => <div className="u-grid-row" key={step}>
                  <div className="u-time-label">{step % 2 === 0 ? clock(step) : ""}</div>
                  {DAYS.map((_, day) => {
                    const count = freeCount(day, step, week, total);
                    const free = count === total;
                    const selected = !marking && selection?.day === day && step >= selection.step && step < selection.step + duration / 30;
                    const selectable = canSelect(day, step);
                    const isMarked = marked.has(`${day}:${step}`);
                    const key = `${day}:${step}`;
                    return <button type="button" key={key} className={`u-time-cell ${step % 2 === 0 ? "is-hour" : ""} ${free ? "is-free" : `u-busy-${total - count}`} ${selected ? "is-selected" : ""} ${selected && step === selection.step ? "is-selection-start" : ""} ${selected && step === selection.step + duration / 30 - 1 ? "is-selection-end" : ""} ${marking && isMarked ? "is-marked" : ""} ${day > 4 ? "is-weekend" : ""}`} aria-label={`${DAYS[day]}, ${dateLabel(day, week)}, ${clock(step)}: ${marking ? (isMarked ? "окно отмечено" : "отметить окно") : `свободны ${count} из ${total}${selectable ? ", выбрать слот" : ""}`}`} aria-pressed={marking ? isMarked : selected} aria-disabled={!marking && !selectable} onClick={() => pick(day, step)}>
                      {marking ? (isMarked && <Icon name="check" size={14} />) : selected ? (step === selection.step && <span className="u-cell-selection-label"><Icon name="clock" size={12} />{clock(selection.step)}</span>) : free && step % 2 === 0 ? <span className="u-cell-free-label">{total} из {total}</span> : <span className="u-cell-detail">{count} из {total}</span>}
                    </button>;
                  })}
                </div>)}
                {!marking && visibleMeetings.map((meeting) => <button key={meeting.id} type="button" className="u-calendar-meeting" style={{ gridColumn: `${meeting.day + 2} / span 1`, gridRow: `${meeting.step + 2} / span ${meeting.duration / 30}` }} onClick={() => { setActiveView("meetings"); }} aria-label={`${meeting.title}, ${DAYS[meeting.day]}, ${clock(meeting.step)}`}><span>{clock(meeting.step)}</span><strong>{meeting.title}</strong></button>)}
              </div></div> : <div className="u-meetings-view"><h3>Договорённости на эту неделю</h3>{visibleMeetings.length === 0 ? <div className="u-empty"><Icon name="calendar" size={32} /><h3>Пока всё впереди</h3><p>Выберите общее окно на сетке и назначьте первую встречу.</p><button className="u-button u-button-primary" type="button" onClick={() => setActiveView("calendar")}>Выбрать время<Icon name="arrow" /></button></div> : visibleMeetings.map((meeting) => <article className="u-meeting-row" key={meeting.id}><div className="u-meeting-date"><strong>{dayDate(meeting.day, week).getUTCDate()}</strong><span>{DAYS[meeting.day]}</span></div><div><h3>{meeting.title}</h3><p>{clock(meeting.step)}–{clock(meeting.step + meeting.duration / 30)}, МСК</p><small>Команда проекта</small></div><button type="button" className="u-icon-button" aria-label={`Удалить демовстречу «${meeting.title}»`} onClick={() => { setMeetings((previous) => previous.filter((item) => item.id !== meeting.id)); notify("Демонстрационная встреча удалена."); }}><Icon name="close" /></button></article>)}</div>}

              <footer className="u-calendar-footer"><div className="u-legend"><span><i className="u-legend-free" />Общее окно</span><span><i className="u-legend-busy" />Кто-то занят</span><span><i className="u-legend-meeting" />Встреча</span></div><span className="u-calendar-help">{marking ? "Кликните, чтобы отметить или убрать окно" : "Нажмите на общее окно, чтобы выбрать время"}</span></footer>
            </section>

            <aside className="u-sidebar">
              <section className="u-slot-panel" ref={selectionRef} aria-labelledby="u-slot-title"><div className="u-slot-heading"><span className="u-slot-symbol"><Icon name={selection ? "check" : "clock"} /></span><h2 id="u-slot-title">{selection ? "Кажется, мы совпали" : "Найдём общее время"}</h2></div>
                {selection ? <><div className="u-slot-date">{DAYS[selection.day]}, {dateLabel(selection.day, week)}</div><div className="u-slot-time">{clock(selection.step)}<span>—</span>{clock(selection.step + duration / 30)}</div><div className="u-slot-meta"><span className="u-avatar-stack">{PEOPLE.slice(0, total).map((person) => <span key={person.name} className={`u-avatar u-avatar-${person.color}`}>{person.initials}</span>)}</span><span>{allReady ? "Свободны все четверо" : "Свободны 3 из 4"}<small>{duration} минут, МСК</small></span></div><label className="u-meeting-title">Название встречи<input value={title} maxLength={70} onChange={(event) => setTitle(event.target.value)} placeholder="Например, обсудить проект" /></label>{!allReady && <label className="u-confirm-incomplete"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>Назначить без данных Марии</span></label>}<button type="button" className="u-button u-button-fix" disabled={(!allReady && !confirmed) || !canSelect(selection.day, selection.step)} onClick={fixMeeting}>Зафиксировать встречу<Icon name="arrow" /></button><p className="u-slot-footnote">{allReady ? "Встреча появится в расписании команды" : "Участники с неизвестной занятостью могут быть заняты"}</p></> : <div className="u-slot-empty"><p>Выберите подходящее окно на сетке. Здесь появятся детали встречи.</p><Icon name="arrow" size={28} /></div>}
              </section>

              <section className="u-team-panel"><div className="u-section-heading"><h2>Команда проекта</h2><span className="u-ready-count">{total}/4</span></div><p className="u-section-subtitle">{allReady ? "Все поделились занятостью" : "Ждём ещё одного участника"}</p><ul className="u-people-list">{PEOPLE.map((person, index) => <li key={person.name}><span className={`u-avatar u-avatar-${person.color}`}>{person.initials}</span><div><strong>{person.name}{index === 0 && <span className="u-you-label">вы</span>}</strong><small>{index === 3 && !allReady ? "Ещё не подключилась" : person.source}</small></div>{index === 3 && !allReady ? <Icon name="clock" size={15} /> : <Icon name="check" className="u-person-ready" size={15} />}</li>)}</ul><button type="button" className="u-text-button u-manual-button" onClick={() => { setMarking(!marking); setActiveView("calendar"); if (!marking) notify("Кликайте по клеткам: так выглядит ручной ввод в макете."); }}><Icon name="edit" size={16} />{marking ? "Закрыть разметку" : "Мои свободные окна"}<Icon name="chevron" size={14} /></button></section>
              <div className="u-sync-line"><Icon name="refresh" size={14} className={refreshing ? "u-is-spinning" : ""} /><span>Демообновление в {updated}</span><button type="button" onClick={refresh} disabled={refreshing}>{refreshing ? "Обновляем" : "Обновить"}</button></div>
            </aside>
          </div>

          <div className="u-privacy-note"><Icon name="check" size={14} /><span>Только занятость. Названия ваших событий остаются у вас.</span><span className="u-demo-label">Все данные на этой странице — демонстрационные</span></div>
        </main>
        <footer className="u-app-footer"><span><Mark small />Время, которое объединяет.</span><Link to="/">Рабочее приложение<Icon name="external" size={14} /></Link></footer>
      </div>

      <div className="u-studio-footer"><div><strong>{currentTheme.title}</strong><span>{currentTheme.note}</span></div><label className="u-demo-toggle"><input type="checkbox" checked={!allReady} onChange={(event) => { setAllReady(!event.target.checked); setConfirmed(false); }} /><span>Показать неполные данные</span></label></div>
      <div className={`u-toast ${notice ? "is-visible" : ""}`} role="status" aria-live="polite">{notice && <><Icon name="check" size={18} /><span>{notice}</span><button type="button" aria-label="Закрыть сообщение" onClick={() => setNotice("")}><Icon name="close" size={16} /></button></>}</div>
    </div>
  );
}
