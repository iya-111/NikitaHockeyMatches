import { recordedOutcome } from "./model.js";
import { matchTeams, type scheduleProgress } from "./next-match.js";

export function nikitaStatistics(
  teamId: string, schedule: Pick<ReturnType<typeof scheduleProgress>, "results" | "options">,
) {
  let played = 0;
  let wins = 0;
  let losses = 0;
  let goals = 0;
  let matchesWithGoals = 0;

  for (const [matchId, result] of schedule.results) {
    const options = schedule.options.get(matchId);
    if (!options) continue;
    const side = matchTeams(options).indexOf(teamId);
    const outcome = recordedOutcome(result);
    if (side === -1 || outcome === undefined) continue;

    played++;
    if (outcome === side) wins++;
    else if (outcome !== "draw") losses++;
    if (result.nikitaGoals !== undefined) {
      goals += result.nikitaGoals;
      matchesWithGoals++;
    }
  }

  return { played, wins, losses, goals, matchesWithGoals };
}

export function teamStatistics(
  schedule: Pick<ReturnType<typeof scheduleProgress>, "results" | "options">,
) {
  const totals = new Map<string, { played: number; wins: number; points: number; goals: number; matchesWithScore: number }>();
  for (const [matchId, result] of schedule.results) {
    const options = schedule.options.get(matchId);
    const outcome = recordedOutcome(result);
    if (!options || outcome === undefined) continue;

    const teams = matchTeams(options);
    if (teams[0] && teams[0] === teams[1]) continue;
    teams.forEach((team, side) => {
      if (!team) return;
      const stats = totals.get(team) ?? { played: 0, wins: 0, points: 0, goals: 0, matchesWithScore: 0 };
      stats.played++;
      if (outcome === side) stats.wins++;
      stats.points += outcome === side ? 2 : outcome === "draw" ? 1 : 0;
      if (result.goals) {
        stats.goals += result.goals[side];
        stats.matchesWithScore++;
      }
      totals.set(team, stats);
    });
  }
  return totals;
}
