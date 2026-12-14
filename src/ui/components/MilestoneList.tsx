import type { Milestones } from "../../ipc/bindings/Milestones";

/** "Module complete" and newly earned badges, in words (part of a live result region). */
export function MilestoneList({ milestones }: { milestones: Milestones }) {
  if (milestones.module_completed_xp === null && milestones.achievements.length === 0) return null;
  return (
    <ul className="milestones">
      {milestones.module_completed_xp !== null && (
        <li>
          <span aria-hidden="true">🏁 </span>Module complete: +{milestones.module_completed_xp} XP
        </li>
      )}
      {milestones.achievements.map((a) => (
        <li key={a.id}>
          <span aria-hidden="true">🏅 </span>Badge earned: {a.title}
        </li>
      ))}
    </ul>
  );
}
