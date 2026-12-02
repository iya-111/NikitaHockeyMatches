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
