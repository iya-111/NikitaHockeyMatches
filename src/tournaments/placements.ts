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

  const confirmedCups = new Map<string, Set<number>>();
  for (const stage of tournament.placementStages) {
    if (stage.kind !== "roundRobin") continue;
    for (const matchId of stage.matchIds) {
      for (const candidates of options.get(matchId)!) {
        if (candidates.size !== 1) continue;
        const team = [...candidates][0];
        const cups = confirmedCups.get(team) ?? new Set<number>();
        cups.add(stage.firstPlace);
        confirmedCups.set(team, cups);
      }
    }
  }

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
        // Если команда уже определилась в другом кубке, она не может занять место в этом.
        const candidates = [...options.get(id)![side]].filter((team) => {
          const cups = confirmedCups.get(team);
          return cups?.size !== 1 || cups.has(stage.firstPlace);
        });
        const index = sources.findIndex((source) => sameSource(source.participant, participant));
        if (index === -1) return sources.push({ participant, teams: new Set(candidates) }) - 1;
        const source = sources[index];
        source.teams = new Set(candidates.filter((team) => source.teams.has(team)));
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

function canAssignAll(
  calculated: ReadonlyMap<string, ReadonlySet<number>>, assigned: ReadonlyMap<string, number>,
): boolean {
  const occupying = new Map<number, string>();
  for (const [team, place] of assigned) {
    if (!calculated.get(team)?.has(place) || occupying.has(place)) return false;
    occupying.set(place, team);
  }

  // Подбираем свободное место каждой команде, не двигая ручные назначения.
  function findPlace(team: string, visited: Set<number>): boolean {
    for (const place of calculated.get(team)!) {
      if (visited.has(place)) continue;
      visited.add(place);
      const occupant = occupying.get(place);
      if (occupant === undefined || (!assigned.has(occupant) && findPlace(occupant, visited))) {
        occupying.set(place, team);
        return true;
      }
    }
    return false;
  }

  for (const [team, places] of calculated) {
    if (places.size && !assigned.has(team) && !findPlace(team, new Set())) return false;
  }
  return true;
}

export function placementAssignments(calculated: Map<string, Set<number>>, saved: Record<string, number> = {}) {
  const active = new Map<string, number>();
  const conflicts = new Set<string>();
  for (const [team, place] of Object.entries(saved)) {
    const proposed = new Map(active).set(team, place);
    if (canAssignAll(calculated, proposed)) active.set(team, place);
    else conflicts.add(team);
  }

  const available = new Map<string, Set<number>>();
  const effective = new Map<string, Set<number>>();
  for (const [team, places] of calculated) {
    const others = new Map(active);
    others.delete(team);
    const allowed = new Set([...places].filter((place) =>
      canAssignAll(calculated, new Map(others).set(team, place))));
    available.set(team, allowed);
    const assigned = active.get(team);
    effective.set(team, assigned !== undefined ? new Set([assigned]) : places);
  }

  return { active, conflicts, available, effective };
}

export function confirmedPlace(
  tournament: Tournament, schedule: Schedule, teamId: string, assignedPlaces?: Record<string, number>,
): number | undefined {
  const calculated = finalPlacements(tournament, schedule);
  const places = (assignedPlaces ? placementAssignments(calculated, assignedPlaces).effective : calculated).get(teamId);
  return places?.size === 1 ? places.values().next().value : undefined;
}
