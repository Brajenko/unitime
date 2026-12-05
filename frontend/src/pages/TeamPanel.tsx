import { useState } from "react";
import { memberNote, memberSummary, sortMembers } from "../members";
import { MemberAvatar } from "../MemberAvatar";
import { meetingLabel } from "../meetings";
import { clockIn } from "../tz";
import type { GridMember, Meeting, Team } from "../types";

export function TeamPanel({
  team,
  members,
  meetings,
  error,
  tz,
  avatarColors,
  onCancelMeeting,
}: {
  team: Team | null;
  members: GridMember[];
  meetings: Meeting[];
  error: string | null;
  tz: string;
  avatarColors: ReadonlyMap<string, number>;
  onCancelMeeting: (meeting: Meeting) => void;
}) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const summary = memberSummary(members);
  const now = Date.now();

  if (!team) {
    return (
      <section className="panel-block">
        <h2 className="panel-title">Команда</h2>
        <p className="muted empty-note">
          Сейчас показана только ваша занятость. Выберите команду вверху или создайте новую и пригласите участников.
        </p>
      </section>
    );
  }

  return (
    <>
      <section className="panel-block">
        <h2 className="panel-title">{team.name}</h2>
        <p className="muted panel-caption">Участники · {summary.total || team.members.length}</p>
        <ul className="source-list">
          {sortMembers(members).map((member) => (
            <li key={member.user_id} className="source-item">
              <MemberAvatar userId={member.user_id} email={member.email} color={avatarColors.get(member.user_id)} />
              <span className="source-text">
                <span className="source-name">{member.email}</span>
                <span className="source-meta">{memberNote(member, now)}</span>
                {member.last_synced_at && (
                  <time className="source-meta" dateTime={member.last_synced_at}>
                    Данные от {clockIn(member.last_synced_at, tz)}
                  </time>
                )}
              </span>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setInviteOpen(true);
            copyInvite(inviteUrl(team), setCopied);
          }}
        >
          {copied ? "Ссылка скопирована" : "Пригласить"}
        </button>
        {inviteOpen ? (
          <input
            className="invite-input"
            aria-label="Ссылка для приглашения"
            readOnly
            value={inviteUrl(team)}
            onFocus={(event) => event.target.select()}
          />
        ) : null}
      </section>
      <section className="panel-block">
        <h2 className="panel-title">Встречи</h2>
        {error && <p className="error" role="alert">{error}</p>}
        {!error && meetings.length === 0 ? (
          <p className="muted empty-note">Пока нет встреч. Нажмите на зелёный слот на сетке, чтобы назначить.</p>
        ) : (
          <ul className="source-list">
            {meetings.map((meeting) => (
              <li key={meeting.id} className="source-item">
                <span className="status-mark status-meeting" />
                <span className="source-text">
                  <span className="source-name">{meeting.title ?? "Встреча"}</span>
                  <span className="source-meta">
                    {meetingLabel(meeting, tz)} · {meeting.created_by_email}
                  </span>
                </span>
                {meeting.can_cancel ? (
                  <button
                    type="button"
                    className="source-remove"
                    title="Отменить встречу"
                    aria-label="Отменить встречу"
                    onClick={() => onCancelMeeting(meeting)}
                  >
                    ×
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function inviteUrl(team: Team): string {
  return `${window.location.origin}/join/${team.invite_token}`;
}

async function copyInvite(url: string, setCopied: (value: boolean) => void) {
  try {
    if (!navigator.clipboard) return;
    await navigator.clipboard.writeText(url);
    setCopied(true);
  } catch {
    setCopied(false);
  }
}
