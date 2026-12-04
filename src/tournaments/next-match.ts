import { possibleRanks, type RankedMatch } from "./ranking.js";
import { recordedOutcome, type MatchGoals, type MatchOutcome, type Participant, type Side, type Tournament } from "./model.js";

export type Teams = readonly [string | null, string | null];

export type MatchResult = { matchId: string; teams: Teams } & (
  | { goals: MatchGoals; nikitaGoals?: number; outcome?: never }
  | { outcome: MatchOutcome; goals?: never; nikitaGoals?: never }
);

export interface NextChoice {
  matchId: string;
  side: Side;
  opponentId?: string;
}

export interface TournamentProgress {
  results: MatchResult[];
  choice: NextChoice | null;
  lineups?: Record<string, Teams>;
  assignedPlaces?: Record<string, number>;
  bestPlayerOfTournament?: boolean;
}

type Options = readonly [ReadonlySet<string>, ReadonlySet<string>];

function groupPlaces(tournament: Tournament, results: Map<string, MatchResult>): Map<string, Set<string>[]> {
  const places = new Map<string, Set<string>[]>();
  for (const group of tournament.groups) {
    const ids = group.teams.map((team) => team.id);
    const matches: RankedMatch[] = [];
    for (const match of tournament.matches) {
      const [first, second] = match.participants;
      if (first.kind !== "team" || second.kind !== "team") continue;
      const a = ids.indexOf(first.teamId);
      const b = ids.indexOf(second.teamId);
      if (a < 0 || b < 0) continue;
      matches.push({ sides: [a, b], ...results.get(match.id) });
    }
    places.set(group.id, possibleRanks(ids, matches));
  }
  return places;
}

function participantSource(participant: Participant): [string, string | number] | null {
  if (participant.kind === "team") return null;
  if (participant.kind === "groupPlace") return [`group:${participant.groupId}`, participant.place];
  return [`match:${participant.matchId}`, participant.kind];
}

function resolveMatches(tournament: Tournament, results: Map<string, MatchResult>,
  lineups: Record<string, Teams> = {},
) {
  const groups = groupPlaces(tournament, results);
  const options = new Map<string, Options>();
  const known = new Map<string, string>();
  const editableOptions = new Map<string, Options>();
  const lineupConflicts = new Set<string>();
  const assignments: { team: string; participant: Participant; start: string; end: string }[] = [];

  // Сохранённый состав уточняет источник участника для следующих матчей той же ветки.
  function constrain(participant: Participant, team: string): void {
    if (participant.kind === "groupPlace") {
      const ranks = groups.get(participant.groupId)!;
      const index = participant.place - 1;
      if (!ranks[index].has(team)) return;
      ranks.forEach((rank, place) => {
        if (place === index) ranks[place] = new Set([team]);
        else rank.delete(team);
      });
    } else if (participant.kind !== "team") {
      known.set(`${participant.kind}:${participant.matchId}`, team);
    }
  }

  for (const match of tournament.matches) {
    results.get(match.id)?.teams.forEach((team, side) => {
      if (team) constrain(match.participants[side], team);
    });
  }

  function participantOptions(participant: Participant): ReadonlySet<string> {
    if (participant.kind === "team") return new Set([participant.teamId]);
    if (participant.kind === "groupPlace") return groups.get(participant.groupId)![participant.place - 1];

    const knownTeam = known.get(`${participant.kind}:${participant.matchId}`);
    const previous = options.get(participant.matchId)!;
    const result = results.get(participant.matchId);
    const outcome = recordedOutcome(result);
    const candidates = outcome === undefined || outcome === "draw"
      ? new Set([...previous[0], ...previous[1]])
      : previous[participant.kind === "winner" ? outcome : 1 - outcome];
    if (knownTeam && candidates.has(knownTeam)) return new Set([knownTeam]);
    const opposite = known.get(`${participant.kind === "winner" ? "loser" : "winner"}:${participant.matchId}`);
    return opposite ? new Set([...candidates].filter((team) => team !== opposite)) : candidates;
  }

  for (const match of tournament.matches) {
    const first = participantOptions(match.participants[0]);
    const second = participantOptions(match.participants[1]);
    const result = results.get(match.id);
    const lineup = lineups[match.id];
    const knownFirst = result?.teams[0];
    const knownSecond = result?.teams[1];
    const available: Options = [
      knownFirst ? new Set([knownFirst]) : new Set([...first].filter((team) => team !== knownSecond)),
      knownSecond ? new Set([knownSecond]) : new Set([...second].filter((team) => team !== knownFirst)),
    ];
    editableOptions.set(match.id, available);
    const assigned = ([0, 1] as const).map((side) => {
      const team = lineup?.[side];
      if (!team) return null;
      const source = participantSource(match.participants[side]);
      const conflicts = assignments.some((entry) => {
        if (entry.team === team && entry.start < match.end && match.start < entry.end) return true;
        const prior = participantSource(entry.participant);
        return source && prior && source[0] === prior[0] &&
          ((source[1] === prior[1]) !== (entry.team === team));
      });
      if (!conflicts && available[side].has(team) && !(
        available[1 - side].size === 1 && available[1 - side].has(team)
      )) return team;
      lineupConflicts.add(match.id);
      return null;
    });
    const [a, b] = assigned;
    options.set(match.id, a && a === b ? available : [
      a ? new Set([a]) : b ? new Set([...available[0]].filter((team) => team !== b)) : available[0],
      b ? new Set([b]) : a ? new Set([...available[1]].filter((team) => team !== a)) : available[1],
    ]);
    if (a && a === b) {
      lineupConflicts.add(match.id);
    } else {
      [a ?? knownFirst, b ?? knownSecond].forEach((team, side) => {
        if (team) assignments.push({ team, participant: match.participants[side], start: match.start, end: match.end });
      });
    }
  }
  return { options, editableOptions, lineupConflicts };
}

export function matchTeams(options: Options): Teams {
  const [first, second] = options;
  return [
    first.size === 1 ? [...first][0] : null,
    second.size === 1 ? [...second][0] : null,
  ];
}

export function scheduleProgress(tournament: Tournament, progress: TournamentProgress) {
  const results = new Map(progress.results.map((result) => [result.matchId, result]));
  const { options, editableOptions, lineupConflicts } = resolveMatches(tournament, results, progress.lineups);
  const teamId = tournament.nikitaTeamId;
  const pending = tournament.matches.filter((match) =>
    !results.has(match.id) && options.get(match.id)!.some((teams) => teams.has(teamId)));
  const lastPlayed = tournament.matches.reduce((last, match) => {
    const playedByNikita = results.has(match.id) && matchTeams(options.get(match.id)!).includes(teamId);
    return playedByNikita && match.start > last ? match.start : last;
  }, "");

  const remaining = pending.filter((match) => match.start >= lastPlayed ||
    match.participants.some((participant) => participant.kind === "team" && participant.teamId === teamId));
  const frontier = remaining.filter((match) =>
    !remaining.some((earlier) => earlier.start < match.start &&
      options.get(earlier.id)!.some((teams) => teams.size === 1 && teams.has(teamId))) &&
    options.get(match.id)!.some((teams, side) => {
      if (!teams.has(teamId)) return false;
      const source = match.participants[side];
      if (source.kind === "team" || source.kind === "groupPlace") return true;
      return !remaining.some((earlier) => earlier.start < match.start &&
        (earlier.id === source.matchId || earlier.participants.some((participant) =>
          participant.kind === source.kind && participant.matchId === source.matchId)));
    }));
  const choice = progress.choice;
  const selected = choice && frontier.some((match) => match.id === choice.matchId &&
    options.get(match.id)![choice.side].has(teamId)) ? choice : null;
  const opponentId = selected?.opponentId;
  const selectedOpponent = selected && opponentId && opponentId !== teamId &&
    options.get(selected.matchId)![1 - selected.side].has(opponentId) ? opponentId : undefined;

  return { results, options, editableOptions, lineupConflicts, remaining, frontier, selected, selectedOpponent };
}

export function updateMatchResult(tournament: Tournament, progress: TournamentProgress, score: MatchResult) {
  if (!score.goals && score.teams.includes(tournament.nikitaTeamId)) {
    throw new Error("Для матча команды Никиты укажите точный счёт.");
  }
  if (score.goals && score.nikitaGoals !== undefined) {
    const side = score.teams.indexOf(tournament.nikitaTeamId);
    if (side === -1 || !Number.isInteger(score.nikitaGoals) ||
      score.nikitaGoals < 0 || score.nikitaGoals > score.goals[side]) {
      throw new Error("Укажите целое число шайб Никиты от нуля до числа шайб его команды.");
    }
  }

  const edited = tournament.matches.find((match) => match.id === score.matchId)!;
  const results = [...progress.results.filter((result) => result.matchId !== score.matchId), score];
  const removed: string[] = [];
  for (const match of tournament.matches) {
    if (match.start <= edited.start) continue;
    const result = results.find((entry) => entry.matchId === match.id);
    if (!result) continue;
    const priorIds = new Set(tournament.matches.filter((prior) => prior.start < match.start).map((prior) => prior.id));
    const priorOptions = (entries: MatchResult[]) => resolveMatches(tournament, new Map(entries
      .filter((entry) => priorIds.has(entry.matchId))
      .map((entry) => [entry.matchId, entry])), progress.lineups).options.get(match.id)!;
    const previouslyKnown = matchTeams(priorOptions(progress.results));
    const options = priorOptions(results);
    if (result.teams.some((team, side) => {
      const previous = team ?? previouslyKnown[side];
      return previous && !options[side].has(previous);
    })) {
      removed.push(match.label);
      results.splice(results.indexOf(result), 1);
    }
  }
  return {
    removed,
    progress: {
      ...progress,
      results,
      choice: progress.choice?.matchId === score.matchId ? null : progress.choice,
    },
  };
}

export function updateMatchLineup(tournament: Tournament, progress: TournamentProgress, matchId: string, teams: Teams) {
  const previous = scheduleProgress(tournament, progress);
  const available = previous.editableOptions.get(matchId);
  if (!available || (teams[0] && teams[0] === teams[1]) ||
    teams.some((team, side) => team && (!available[side].has(team) ||
      (available[1 - side].size === 1 && available[1 - side].has(team))))) {
    throw new Error("Выберите разные команды из допустимых участников матча.");
  }

  const lineups = { ...progress.lineups };
  if (teams.some(Boolean)) lineups[matchId] = teams;
  else delete lineups[matchId];
  const choice = progress.choice;
  const next = {
    ...progress,
    lineups,
    choice: choice?.matchId === matchId && choice.opponentId ? { matchId, side: choice.side } : choice,
  };
  const conflicts = scheduleProgress(tournament, next).lineupConflicts;
  if (conflicts.has(matchId) || [...conflicts].some((id) => !previous.lineupConflicts.has(id))) {
    throw new Error("Состав противоречит участникам другого матча.");
  }
  return next;
}
