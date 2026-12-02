import { recordedOutcome, type Participant, type Tournament } from "./model.js";
import type { scheduleProgress } from "./next-match.js";
import { possibleRanks } from "./ranking.js";

type Schedule = Pick<ReturnType<typeof scheduleProgress>, "options" | "results">;

function sameSource(first: Participant, second: Participant): boolean {
  if (first.kind === "team") return second.kind === "team" && first.teamId === second.teamId;
  if (first.kind === "groupPlace") {
    return second.kind === "groupPlace" && first.groupId === second.groupId && first.place === second.place;
  }
  return (second.kind === "winner" || second.kind === "loser") &&
    first.kind === second.kind && first.matchId === second.matchId;
}

export function finalPlacements(tournament: Tournament, schedule: Schedule): Map<string, Set<number>> {
  const { options, results } = schedule;
  const placements = new Map(tournament.groups.flatMap((group) =>
    group.teams.map((team) => [team.id, new Set<number>()] as const)));

  for (const stage of tournament.placementStages) {
    if (stage.kind === "placementMatch") {
      const participants = options.get(stage.matchId)!;
      const result = results.get(stage.matchId);
      const winner = recordedOutcome(result);
      participants.forEach((teams, side) => {
        for (const team of teams) {
          if (winner === undefined || winner === "draw" || winner === side) placements.get(team)!.add(stage.firstPlace);
          if (winner === undefined || winner === "draw" || winner !== side) placements.get(team)!.add(stage.firstPlace + 1);
        }
      });
      continue;
    }

    // Один источник обозначает одну и ту же команду во всех матчах кубка.
    const sources: { participant: Participant; teams: Set<string> }[] = [];
    const matches = stage.matchIds.map((id) => {
      const match = tournament.matches.find((item) => item.id === id)!;
      const sides = ([0, 1] as const).map((side) => {
        const participant = match.participants[side];
        const candidates = options.get(id)![side];
        const index = sources.findIndex((source) => sameSource(source.participant, participant));
        if (index === -1) return sources.push({ participant, teams: new Set(candidates) }) - 1;
        const source = sources[index];
        source.teams = new Set([...source.teams].filter((team) => candidates.has(team)));
        return index;
      });
      return { sides: [sides[0], sides[1]] as const, ...results.get(id) };
    });

    // Место зависит от номера участника в сетке. Результаты всех допустимых составов используют один порядок мест.
    const ranks = possibleRanks(sources.map((_, index) => index), matches);
    const lineup: string[] = [];
    function applyLineups(index: number): void {
      const source = sources[index];
      if (!source) {
        ranks.forEach((slots, place) => {
          for (const slot of slots) placements.get(lineup[slot])!.add(stage.firstPlace + place);
        });
        return;
      }
      for (const team of source.teams) {
        if (lineup.includes(team)) continue;
        lineup.push(team);
        applyLineups(index + 1);
        lineup.pop();
      }
    }
    applyLineups(0);
  }
  return placements;
}

export function confirmedPlace(tournament: Tournament, schedule: Schedule, teamId: string): number | undefined {
  const places = finalPlacements(tournament, schedule).get(teamId);
  return places?.size === 1 ? places.values().next().value : undefined;
}
