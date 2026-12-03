import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { MemberAvatar } from "../MemberAvatar";
import type { groupMembersByAvailability } from "../members";

type Props = {
  id: string;
  range: string;
  anchor: HTMLButtonElement;
  groups: ReturnType<typeof groupMembersByAvailability>;
  avatarColors: ReadonlyMap<string, number>;
  onEnter: () => void;
  onLeave: () => void;
};

const sections = [
  { key: "free", label: "Свободны" },
  { key: "busy", label: "Заняты" },
  { key: "withoutData", label: "Без данных" },
] as const;

export function AvailabilityTooltip({ id, range, anchor, groups, avatarColors, onEnter, onLeave }: Props) {
  const popup = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = popup.current;
    if (!element) return;

    function position() {
      if (!element) return;
      const gap = 8;
      const rect = anchor.getBoundingClientRect();
      const container = anchor.closest(".grid-wrap")?.getBoundingClientRect();
      const outsideGrid = container && (rect.left >= container.right || rect.right <= container.left);
      if (outsideGrid || rect.bottom < 0 || rect.top > window.innerHeight) {
        element.style.visibility = "hidden";
        return;
      }

      const above = Math.max(0, rect.top - gap);
      const below = Math.max(0, window.innerHeight - rect.bottom - gap);
      const desiredHeight = Math.min(element.scrollHeight + 2, 340);
      const showAbove = above >= desiredHeight || above >= below;
      element.style.maxHeight = `${Math.min(desiredHeight, showAbove ? above : below)}px`;
      const left = rect.left + (rect.width - element.offsetWidth) / 2;
      element.style.left = `${Math.max(gap, Math.min(left, window.innerWidth - element.offsetWidth - gap))}px`;
      element.style.top = `${showAbove ? rect.top - element.offsetHeight : rect.bottom}px`;
      element.style.visibility = "visible";
    }

    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [anchor, groups, range]);

  return createPortal(
    <div ref={popup} id={id} role="tooltip" className="availability-tip"
      onMouseEnter={onEnter} onMouseLeave={onLeave}
    >
      <strong className="availability-tip-range">{range}</strong>
      {sections.map(({ key, label }) => groups[key].length > 0 && (
        <div className={`availability-group availability-group-${key}`} key={key}>
          <strong>{label}</strong>
          <ul>
            {groups[key].map((member) => (
              <li key={member.user_id}>
                <MemberAvatar userId={member.user_id} email={member.email} color={avatarColors.get(member.user_id)} />
                <span>{member.email}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>,
    document.body,
  );
}
