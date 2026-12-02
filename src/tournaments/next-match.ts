import type { Tournament } from "./model.js";

const localClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Yekaterinburg",
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function remainingNikitaMatchIds(tournament: Tournament, now: Date): string[] {
  const local = Object.fromEntries(localClock.formatToParts(now).map(({ type, value }) => [type, value]));
  const localDate = `${local.year}-${local.month}-${local.day}`;
  if (localDate > tournament.date) return [];

  const localTime = `${local.hour}:${local.minute}`;
  return tournament.matches
    .filter((match) => (localDate < tournament.date || localTime < match.end) &&
      match.participants.some((participant) => participant.kind === "team" &&
        participant.teamId === tournament.nikitaTeamId))
    .sort((first, second) => first.start.localeCompare(second.start))
    .map((match) => match.id);
}
