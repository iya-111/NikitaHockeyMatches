import { finalPlacements } from "./placements.js";
import { loadTournamentProgress, saveTournamentProgress } from "../database.js";
import { matchTeams, scheduleProgress, updateMatchResult, type MatchResult, type NextChoice,
  type Teams, type TournamentProgress } from "./next-match.js";
import { arctic } from "./arctic.js";
import { ekids } from "./ekids.js";
import { recordedOutcome, type Match, type Participant, type Tournament } from "./model.js";

const tournaments = [arctic, ekids];
const dateFormatter = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
});

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K, content: string, className = "",
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = content;
  if (className) node.className = className;
  return node;
}

function date(tournament: Tournament): HTMLTimeElement {
  const node = element("time", dateFormatter.format(new Date(tournament.date)), "muted");
  node.dateTime = tournament.date;
  return node;
}

function icon(tournament: Tournament): HTMLElement {
  const node = element("span", tournament.icon, "tournament-icon");
  node.setAttribute("aria-hidden", "true");
  return node;
}

function participantName(tournament: Tournament, participant: Participant): string {
  switch (participant.kind) {
    case "team":
      return tournament.groups.flatMap((group) => group.teams)
        .find((team) => team.id === participant.teamId)!.name;
    case "groupPlace":
      return `${participant.place}-е место группы ${participant.groupId}`;
    case "winner":
    case "loser": {
      const match = tournament.matches.find((match) => match.id === participant.matchId)!;
      const outcome = participant.kind === "winner" ? "Победитель" : "Проигравший";
      return `${outcome} · ${match.label}`;
    }
  }
}

function showCatalog(container: HTMLElement): void {
  const list = element("ul", "", "tournament-list");
  for (const tournament of tournaments) {
    const item = element("li", "");
    const link = element("a", "", "tournament-card");
    link.href = `#${tournament.id}`;
    const details = element("span", "", "tournament-details");
    details.append(element("strong", tournament.name), date(tournament));
    link.append(icon(tournament), details);
    item.append(link);
    list.append(item);
  }
  container.append(element("h1", "Турниры"), list);
}

function showTournament(
  container: HTMLElement, tournament: Tournament, progress: TournamentProgress,
  save: (next: TournamentProgress) => Promise<void>,
): void {
  const back = element("a", "← Все турниры", "tournament-back");
  back.href = "#";
  const heading = element("h1", "");
  heading.append(icon(tournament), tournament.name);
  container.append(back, heading, date(tournament), element("h2", "Команды"));

  const groups = element("div", "", "team-groups");
  for (const group of tournament.groups) {
    const section = element("section", "", "tournament-panel");
    const teams = element("ul", "", "team-list");
    for (const team of group.teams) {
      const item = element("li", "");
      const name = element("strong", team.name);
      if (team.id === tournament.nikitaTeamId) {
        name.classList.add("nikita-team-name");
      }
      item.append(name, element("span", team.city, "muted"));
      teams.append(item);
    }
    section.append(element("h3", `Группа ${group.id}`), teams);
    groups.append(section);
  }

  const scheduleHeading = element("h2", "Расписание игр");
  scheduleHeading.id = "schedule-heading";
  const state = scheduleProgress(tournament, progress);
  container.append(groups, scheduleHeading, scheduleTable(tournament, progress, state, save), placementTable(tournament, state));
}

function scheduleTable(
  tournament: Tournament, progress: TournamentProgress, state: ReturnType<typeof scheduleProgress>,
  save: (next: TournamentProgress) => Promise<void>,
): HTMLElement {
  const nextIds = state.selected ? [state.selected.matchId] : state.frontier.map((match) => match.id);
  const teamNames = new Map(tournament.groups.flatMap((group) => group.teams.map((team) => [team.id, team.name])));
  const wrapper = element("div", "");
  const status = element("p", "");
  status.setAttribute("role", "status");
  if (progress.choice && !state.selected) status.textContent = "Выбранная игра больше не подходит по введённым результатам.";
  wrapper.append(status);

  async function change(next: TournamentProgress, control: HTMLButtonElement): Promise<void> {
    control.disabled = true;
    try {
      await save(next);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Не удалось сохранить данные.";
      control.disabled = false;
    }
  }

  if (progress.choice) {
    const clear = element("button", "Отменить выбор следующего матча", "match-action");
    clear.type = "button";
    clear.onclick = () => void change({ ...progress, choice: null }, clear);
    wrapper.append(clear);
  }

  const rinks = [...new Set(tournament.matches.map((match) => match.rink))].sort((a, b) => a - b);
  const slots = new Map<string, Map<number, Match>>();
  for (const match of tournament.matches) {
    const time = `${match.start}–${match.end}`;
    const slot = slots.get(time) ?? new Map<number, Match>();
    slot.set(match.rink, match);
    slots.set(time, slot);
  }

  const scroll = element("div", "", "schedule-scroll");
  scroll.tabIndex = 0;
  scroll.setAttribute("role", "region");
  scroll.setAttribute("aria-labelledby", "schedule-heading");

  const table = element("table", "", "schedule-table");
  table.setAttribute("aria-labelledby", "schedule-heading");
  const header = table.createTHead().insertRow();
  for (const label of ["Время", ...rinks.map((rink) => `Поле ${rink}`)]) {
    const cell = element("th", label);
    cell.scope = "col";
    header.append(cell);
  }

  const body = table.createTBody();
  for (const [time, slot] of [...slots.entries()].sort(([first], [second]) => first.localeCompare(second))) {
    const row = body.insertRow();
    const [start, end] = time.split("–");
    const timeCell = element("th", "", "schedule-time");
    timeCell.scope = "row";
    timeCell.setAttribute("aria-label", `С ${start} до ${end}`);
    timeCell.append(
      element("time", start),
      element("span", "–", "schedule-time-divider"),
      element("time", end),
    );
    row.append(timeCell);
    for (const rink of rinks) {
      const match = slot.get(rink);
      const cell = row.insertCell();
      if (!match) {
        cell.textContent = "—";
        continue;
      }

      const result = state.results.get(match.id);
      const options = state.options.get(match.id)!;
      const teams: [string | null, string | null] = [...matchTeams(options)];
      const selection = state.selected?.matchId === match.id ? state.selected : null;
      if (selection) {
        teams[selection.side] = tournament.nikitaTeamId;
        if (teams[1 - selection.side] === tournament.nikitaTeamId) teams[1 - selection.side] = null;
      }
      const nikitaSide = teams.indexOf(tournament.nikitaTeamId);
      if (result && nikitaSide !== -1) {
        const outcome = recordedOutcome(result);
        cell.classList.add(outcome === "draw" ? "nikita-draw" : outcome === nikitaSide ? "nikita-win" : "nikita-loss");
      } else if (nextIds.includes(match.id)) {
        cell.classList.add("nikita-next-match");
      } else if (state.remaining.includes(match)) {
        cell.classList.add("nikita-later-match");
      }

      cell.append(element("p", match.label, "schedule-stage"));
      const names = match.participants.map((participant, side) => {
        const team = teams[side];
        return team ? teamNames.get(team)! : participantName(tournament, participant);
      });
      names.forEach((name, side) => {
        const label = element("div", name);
        if (side === nikitaSide) label.classList.add("nikita-match-team");
        cell.append(label);
      });

      if (result) {
        const outcome = recordedOutcome(result);
        const summary = result.goals?.join(" : ") ??
          (outcome === "draw" || outcome === undefined ? "Ничья" : `Победа: ${names[outcome]}`);
        cell.append(element("strong", summary, "match-score"));
        if (result.nikitaGoals !== undefined) {
          cell.append(element("div", `Шайбы Никиты: ${result.nikitaGoals}`, "muted"));
        }
      }
      if (result || teams.every(Boolean) || (nikitaSide !== -1 && nextIds.includes(match.id))) {
        const action = nikitaSide === -1
          ? (result ? "Изменить результат" : "Ввести результат")
          : (result ? "Изменить счёт" : "Ввести счёт");
        const edit = element("button", action, "match-action");
        edit.type = "button";
        edit.onclick = () => editScore(wrapper, match, teams, names, nikitaSide !== -1, result, async (score) => {
          const updated = updateMatchResult(tournament, progress, score);
          if (updated.removed.length && !window.confirm(
            `Изменились участники следующих матчей: ${updated.removed.join(", ")}. Сбросить их счёт?`,
          )) return false;
          await save(updated.progress);
          return true;
        });
        cell.append(edit);
      }

      if (!selection && state.frontier.includes(match)) {
        const eligible = ([0, 1] as const).filter((side) => options[side].has(tournament.nikitaTeamId));
        if (state.frontier.length > 1 || nikitaSide === -1) {
          for (const side of eligible) {
            const label = eligible.length === 1 ? "Это наша следующая игра" : `Команда Никиты · ${names[side]}`;
            const choose = element("button", label, "match-action");
            choose.type = "button";
            const choice: NextChoice = { matchId: match.id, side };
            choose.onclick = () => void change({ ...progress, choice }, choose);
            cell.append(choose);
          }
        }
      }
    }
  }

  scroll.append(table);
  wrapper.append(scroll);
  return wrapper;
}

function placementLabel(places: number[], teamCount: number): string {
  if (places.length === 0 || places.length === teamCount) return "Не определено";

  const ranges: string[] = [];
  let start = places[0];
  let end = start;
  for (const place of places.slice(1)) {
    if (place === end + 1) {
      end = place;
    } else {
      ranges.push(start === end ? String(start) : `${start}–${end}`);
      start = end = place;
    }
  }
  ranges.push(start === end ? String(start) : `${start}–${end}`);
  return ranges.join(", ");
}

function placementTable(tournament: Tournament, state: ReturnType<typeof scheduleProgress>): HTMLElement {
  const section = element("section", "", "placement-section");
  const heading = element("h2", "Итоговые места");
  heading.id = "placements-heading";
  const table = element("table", "", "placement-table");
  table.setAttribute("aria-labelledby", heading.id);

  const header = table.createTHead().insertRow();
  for (const text of ["Место", "Команда"]) {
    const cell = element("th", text);
    cell.scope = "col";
    header.append(cell);
  }

  const placements = finalPlacements(tournament, state);
  const teams = tournament.groups.flatMap((group) => group.teams).map((team) => ({
    team,
    places: [...placements.get(team.id)!].sort((a, b) => a - b),
  }));
  teams.sort((a, b) => {
    const first = (places: number[]) =>
      places.length === 0 || places.length === teams.length ? Infinity : places[0];
    return first(a.places) - first(b.places) || a.team.name.localeCompare(b.team.name, "ru");
  });

  const body = table.createTBody();
  for (const { team, places } of teams) {
    const row = body.insertRow();
    row.insertCell().textContent = placementLabel(places, teams.length);
    const name = element("th", team.name);
    name.scope = "row";
    row.append(name);
    if (team.id === tournament.nikitaTeamId) {
      row.classList.add("nikita-team");
    }
  }

  section.append(heading, element("p", "Диапазоны мест предварительные, пока часть результатов неизвестна.", "muted"), table);
  return section;
}

function editScore(
  wrapper: HTMLElement, match: Match, teams: Teams, names: string[], includesNikita: boolean,
  result: MatchResult | undefined,
  save: (score: MatchResult) => Promise<boolean>,
): void {
  const dialog = element("dialog", "", "match-dialog");
  const heading = element("h2", match.label);
  heading.id = "score-title";
  dialog.setAttribute("aria-labelledby", heading.id);
  const form = element("form", "");
  const scoreFields = element("fieldset", "", "match-score-fields");
  let format: HTMLSelectElement | undefined;
  if (!includesNikita) {
    const label = element("label", "Результат матча");
    const select = element("select", "");
    for (const [value, text] of [
      ["score", "Ввести точный счёт"],
      ["0", `Победа: ${names[0]}`],
      ["1", `Победа: ${names[1]}`],
      ["draw", "Ничья"],
    ]) {
      const option = element("option", text);
      option.value = value;
      select.append(option);
    }
    select.value = result?.outcome?.toString() ?? "score";
    function updateFields(): void {
      scoreFields.hidden = scoreFields.disabled = select.value !== "score";
    }
    select.addEventListener("change", updateFields);
    updateFields();
    label.append(select);
    form.append(label);
    format = select;
  }
  form.append(scoreFields);
  const inputs = ([0, 1] as const).map((side) => {
    const label = element("label", teams[side] ? names[side] : "Соперник неизвестен");
    const input = element("input", "");
    input.type = "number";
    input.inputMode = "numeric";
    input.min = "0";
    input.max = "999";
    input.required = true;
    input.value = result?.goals?.[side]?.toString() ?? "";
    label.append(input);
    scoreFields.append(label);
    return input;
  });
  let nikitaGoals: HTMLInputElement | undefined;
  if (includesNikita) {
    const label = element("label", "Шайбы Никиты (необязательно)");
    nikitaGoals = element("input", "");
    nikitaGoals.type = "number";
    nikitaGoals.inputMode = "numeric";
    nikitaGoals.min = "0";
    nikitaGoals.max = "999";
    nikitaGoals.value = result?.nikitaGoals?.toString() ?? "";
    label.append(nikitaGoals);
    form.append(label);
  }

  const status = element("p", "");
  status.setAttribute("role", "alert");
  const submit = element("button", "Сохранить", "match-action");
  submit.type = "submit";
  const cancel = element("button", "Отмена", "match-action");
  cancel.type = "button";
  cancel.onclick = () => dialog.close();
  form.append(status, submit, cancel);
  dialog.append(heading, form);
  wrapper.append(dialog);
  dialog.addEventListener("close", () => dialog.remove());
  dialog.addEventListener("cancel", (event) => {
    if (submit.disabled) event.preventDefault();
  });
  form.onsubmit = async (event) => {
    event.preventDefault();
    submit.disabled = true;
    cancel.disabled = true;
    try {
      const outcome = format?.value;
      if (outcome === "0" || outcome === "1" || outcome === "draw") {
        if (await save({ matchId: match.id, teams, outcome: outcome === "draw" ? outcome : outcome === "0" ? 0 : 1 })) {
          dialog.close();
        }
        return;
      }

      const goals = [inputs[0].valueAsNumber, inputs[1].valueAsNumber] as const;
      if (!goals.every((score) => Number.isInteger(score) && score >= 0 && score <= 999)) {
        throw new Error("Укажите целое число шайб от 0 до 999.");
      }
      const score: MatchResult = { matchId: match.id, teams, goals };
      if (nikitaGoals && nikitaGoals.value !== "") score.nikitaGoals = nikitaGoals.valueAsNumber;
      if (await save(score)) dialog.close();
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Не удалось сохранить счёт.";
    } finally {
      submit.disabled = false;
      cancel.disabled = false;
    }
  };
  dialog.showModal();
}

export function mountTournaments(container: HTMLElement): void {
  let renderId = 0;
  let activeTournament: Tournament | undefined;

  async function render(focusHeading = false): Promise<void> {
    const id = ++renderId;
    const tournament = tournaments.find((item) => `#${item.id}` === window.location.hash);
    const sameTournament = activeTournament === tournament;
    activeTournament = tournament;
    document.title = tournament?.name ?? "Хоккейные турниры Никиты";
    if (!sameTournament) container.replaceChildren();
    if (tournament) {
      try {
        const progress = await loadTournamentProgress(tournament.id);
        if (id !== renderId) return;
        const horizontalScroll = container.querySelector(".schedule-scroll")?.scrollLeft ?? 0;
        container.replaceChildren();
        showTournament(container, tournament, progress, async (next) => {
          await saveTournamentProgress(tournament.id, progress, next);
          if (id === renderId) await render();
        });
        const scroll = container.querySelector(".schedule-scroll");
        if (scroll) scroll.scrollLeft = horizontalScroll;
      } catch {
        if (id !== renderId) return;
        container.replaceChildren();
        showCatalog(container);
        const error = element("p", "Не удалось загрузить результаты турнира.");
        error.setAttribute("role", "alert");
        container.append(error);
      }
    } else {
      container.replaceChildren();
      showCatalog(container);
    }
    if (focusHeading) {
      const heading = container.querySelector("h1");
      heading?.setAttribute("tabindex", "-1");
      heading?.focus();
      window.scrollTo(0, 0);
    }
  }

  void render();
  window.addEventListener("hashchange", () => void render(true));
}
