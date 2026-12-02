export interface Team {
  readonly id: string;
  readonly name: string;
  readonly city: string;
}

export interface Group {
  readonly id: string;
  readonly teams: readonly Team[];
}

export type Participant =
  | { readonly kind: "team"; readonly teamId: string }
  | { readonly kind: "groupPlace"; readonly groupId: string; readonly place: number }
  | { readonly kind: "winner" | "loser"; readonly matchId: string };

export interface Match {
  readonly id: string;
  readonly label: string;
  readonly start: string;
  readonly end: string;
  readonly rink: number;
  readonly participants: readonly [Participant, Participant];
}

export type PlacementStage =
  | { readonly kind: "placementMatch"; readonly firstPlace: number; readonly matchId: string }
  | { readonly kind: "roundRobin"; readonly firstPlace: number; readonly matchIds: readonly string[] };

export interface Tournament {
  readonly id: string;
  readonly name: string;
  readonly date: string;
  readonly icon: string;
  readonly nikitaTeamId: string;
  readonly groups: readonly Group[];
  readonly matches: readonly Match[];
  readonly placementStages: readonly PlacementStage[];
}

export const team = (teamId: string): Participant => ({ kind: "team", teamId });
export const place = (groupId: string, place: number): Participant => ({ kind: "groupPlace", groupId, place });
export const winner = (matchId: string): Participant => ({ kind: "winner", matchId });
export const loser = (matchId: string): Participant => ({ kind: "loser", matchId });

export function match(
  id: string, label: string, time: readonly [string, string], rink: number,
  first: Participant, second: Participant,
): Match {
  const [start, end] = time;
  return { id, label, start, end, rink, participants: [first, second] };
}

export function groupMatch(
  groupId: string, round: number, time: readonly [string, string], rink: number,
  teamIds: readonly [string, string],
): Match {
  const [firstTeamId, secondTeamId] = teamIds;
  return match(`group-${rink}-${round}`, `Группа ${groupId}`, time, rink, team(firstTeamId), team(secondTeamId));
}


export type Side = 0 | 1;
export type MatchOutcome = Side | "draw";
export type MatchGoals = readonly [number, number];

export function recordedOutcome(
  result?: { readonly goals?: MatchGoals; readonly outcome?: MatchOutcome },
): MatchOutcome | undefined {
  if (!result?.goals) return result?.outcome;
  const [first, second] = result.goals;
  return first === second ? "draw" : first > second ? 0 : 1;
}
