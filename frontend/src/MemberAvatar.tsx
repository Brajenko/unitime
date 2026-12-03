import { avatarColorIndex } from "./members";

export function MemberAvatar({ userId, email, color = avatarColorIndex(userId) }: {
  userId: string; email: string; color?: number;
}) {
  return (
    <span className="avatar" aria-hidden="true"
      style={{ backgroundColor: `var(--avatar-color-${color + 1})` }}
    >
      {email.slice(0, 2).toUpperCase()}
    </span>
  );
}
