import { nikitaStatistics, teamStatistics } from "./statistics.js";
import { confirmedPlace, finalPlacements, placementAssignments } from "./placements.js";
import { loadTournamentProgress, saveTournamentProgress } from "../database.js";
import { matchTeams, scheduleProgress, updateMatchLineup, updateMatchResult, type MatchResult, type NextChoice,
  type Teams, type TournamentProgress } from "./next-match.js";
import { arctic } from "./arctic.js";
import { ekids } from "./ekids.js";
import { recordedOutcome, type Match, type MatchOutcome, type Participant, type Tournament } from "./model.js";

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

function showCatalog(container: HTMLElement, showResults = true): void {
  const list = element("ul", "", "tournament-list");
  for (const tournament of tournaments) {
    const item = element("li", "");
    const link = element("a", "", "tournament-card");
    link.href = `#${tournament.id}`;
    const details = element("span", "", "tournament-details");
    details.append(element("strong", tournament.name), date(tournament));
    const team = tournament.groups.flatMap((group) => group.teams).find((team) => team.id === tournament.nikitaTeamId);
    if (team) details.append(element("span", team.name, "muted"));
    if (showResults) {
      void loadTournamentProgress(tournament.id).then((progress) => {
        if (!details.isConnected) return;
        const state = scheduleProgress(tournament, progress);
        const place = confirmedPlace(tournament, state, tournament.nikitaTeamId, progress.assignedPlaces);
        const hasAward = progress.bestPlayerOfTournament;
        if (place === undefined && !hasAward) return;

        const result = element("span", "", "tournament-card-result");
        if (place !== undefined && place >= 1 && place <= 3) {
          const trophy = element("span", "🏆", "tournament-trophy");
          trophy.dataset.place = String(place);
          trophy.setAttribute("aria-hidden", "true");
          result.append(trophy);
        }
        if (hasAward) {
          const medal = element("span", "🏅", "tournament-medal");
          medal.setAttribute("role", "img");
          medal.setAttribute("aria-label", "Никита — лучший игрок турнира");
          result.append(medal);
        }
        if (place !== undefined) {
          const rank = element("strong", String(place), "tournament-place");
          rank.setAttribute("aria-label", `${place}-е место`);
          result.append(rank);
        }
        link.append(result);
      }).catch((error: unknown) => console.error("Не удалось загрузить итог турнира.", error));
    }
    link.append(icon(tournament), details);
    item.append(link);
    list.append(item);
  }
  container.append(element("h1", "Турниры"), list);
}

function showTournament(
  container: HTMLElement, tournament: Tournament, progress: TournamentProgress,
  save: (next: TournamentProgress) => Promise<void>, teamsOpen: boolean,
): void {
  const back = element("a", "← Все турниры", "tournament-back");
  back.href = "#";
  const heading = element("h1", "");
  heading.append(icon(tournament), tournament.name);
  container.append(back, heading, date(tournament));

  const teamsSection = element("details", "", "tournament-teams");
  teamsSection.open = teamsOpen;
  const summary = element("summary", "");
  summary.append(element("h2", "Команды"));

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

  teamsSection.append(summary, groups);

  const scheduleHeading = element("h2", "Расписание игр");
  scheduleHeading.id = "schedule-heading";
  const state = scheduleProgress(tournament, progress);
  container.append(
    teamsSection, scheduleHeading, scheduleTable(tournament, progress, state, save),
    placementTable(tournament, state, progress, save), statisticsSection(tournament, state, progress, save),
  );
}

function statisticsSection(
  tournament: Tournament, state: ReturnType<typeof scheduleProgress>, progress: TournamentProgress,
  save: (next: TournamentProgress) => Promise<void>,
): HTMLElement {
  const section = element("section", "");
  const stats = nikitaStatistics(tournament.nikitaTeamId, state);
  const metrics = element("dl", "", "tournament-statistics");
  for (const [label, value] of [
    ["Сыграно матчей", stats.played],
    ["Победы", stats.wins],
    ["Поражения", stats.losses],
    ["Шайбы Никиты", stats.matchesWithGoals || !stats.played ? stats.goals : "—"],
  ]) {
    const item = element("div", "", "tournament-panel");
    item.append(element("dt", String(label)), element("dd", String(value)));
    metrics.append(item);
  }
  section.append(element("h2", "Статистика Никиты"), metrics);
  if (stats.matchesWithGoals < stats.played) {
    section.append(element("p", `Шайбы Никиты указаны в ${stats.matchesWithGoals} из ${stats.played} матчей.`, "muted"));
  }

  const awardLabel = element("label", "", "tournament-award");
  const award = element("input", "");
  award.type = "checkbox";
  award.checked = progress.bestPlayerOfTournament ?? false;
  awardLabel.append(award, "Никита — лучший игрок турнира");
  const status = element("span", "", "muted");
  status.setAttribute("role", "status");
  award.onchange = async () => {
    award.disabled = true;
    try {
      await save({ ...progress, bestPlayerOfTournament: award.checked });
    } catch (error) {
      award.checked = progress.bestPlayerOfTournament ?? false;
      status.textContent = error instanceof Error ? error.message : "Не удалось сохранить награду.";
      award.disabled = false;
    }
  };
  section.append(awardLabel, status);
  return section;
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
  if (progress.choice && !state.selected) {
    status.textContent = "Выбранная игра больше не подходит по введённым результатам.";
  } else if (state.selected?.opponentId && !state.selectedOpponent) {
    status.textContent = "Назначенный соперник больше не подходит по введённым результатам.";
  }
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
      const legacyOpponent = selection ? state.selectedOpponent : undefined;
      if (selection && legacyOpponent && !teams[1 - selection.side]) {
        teams[1 - selection.side] = legacyOpponent;
      }
      const nikitaSide = teams.indexOf(tournament.nikitaTeamId);
      const available = state.editableOptions.get(match.id)!;
      const candidates = ([0, 1] as const).map((side) => {
        if (selection?.side === side || result?.teams[side] ||
          (available[side].size === 1 && !progress.lineups?.[match.id]?.[side])) return [];
        return [...available[side]]
          .map((id) => ({ id, name: teamNames.get(id)! }))
          .sort((a, b) => a.name.localeCompare(b.name, "ru"));
      });
      const outcome = recordedOutcome(result);
      if (result && nikitaSide !== -1) {
        cell.classList.add(outcome === "draw" ? "nikita-draw" : outcome === nikitaSide ? "nikita-win" : "nikita-loss");
      } else if (nextIds.includes(match.id)) {
        cell.classList.add("nikita-next-match");
      } else if (state.remaining.includes(match)) {
        cell.classList.add("nikita-later-match");
      }

      const matchHeader = element("div", "", "match-header");
      matchHeader.append(element("p", match.label, "schedule-stage"));
      cell.append(matchHeader);
      const names = match.participants.map((participant, side) => {
        const team = teams[side];
        return team ? teamNames.get(team)! : participantName(tournament, participant);
      });
      names.forEach((name, side) => {
        const row = element("div", "", "match-team");
        row.append(element(outcome === side ? "strong" : "span", name));
        const goals = result?.goals?.[side];
        if (goals !== undefined) row.append(element("span", String(goals), "match-team-goals"));
        cell.append(row);
      });

      if (result && !result.goals && outcome === "draw") {
        cell.append(element("div", "Ничья", "muted"));
      }
      if (result?.nikitaGoals !== undefined) {
        cell.append(element("div", `Шайбы Никиты: ${result.nikitaGoals}`, "muted"));
      }
      if (state.lineupConflicts.has(match.id)) {
        const warning = element("div", "Назначенный состав больше не подходит по сетке.", "muted");
        cell.append(warning);
      }

      const action = result ? "Изменить результат" : "Редактировать матч";
      const edit = element("button", "", "match-edit");
      edit.type = "button";
      edit.title = action;
      edit.setAttribute("aria-label", `${action}: ${names.join(" — ")}`);
      const pencil = element("img", "", "match-edit-icon");
      pencil.src = new URL("../icons/edit-match.webp", import.meta.url).href;
      pencil.alt = "";
      pencil.width = 19;
      pencil.height = 19;
      edit.append(pencil);
      edit.onclick = () => editScore(
        match, teams, names, tournament.nikitaTeamId, result, candidates,
        async (lineup, score) => {
          const previous = progress.lineups?.[match.id] ?? [null, null];
          const assigned: Teams = [
            candidates[0].length ? lineup[0] : state.lineupConflicts.has(match.id) ? null : previous[0],
            candidates[1].length ? lineup[1] : state.lineupConflicts.has(match.id) ? null : previous[1],
          ];
          const next = assigned.some((team, side) => team !== previous[side]) || legacyOpponent
            ? updateMatchLineup(tournament, progress, match.id, assigned) : progress;
          if (!score) {
            if (next !== progress) await save(next);
            return true;
          }
          const updated = updateMatchResult(tournament, next, score);
          if (updated.removed.length && !window.confirm(
            `Изменились участники следующих матчей: ${updated.removed.join(", ")}. Сбросить их результаты?`,
          )) return false;
          await save(updated.progress);
          return true;
        },
      );
      matchHeader.append(edit);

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
  if (places.length === 0 || places.length === teamCount) return "—";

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

function placementTable(
  tournament: Tournament, state: ReturnType<typeof scheduleProgress>, progress: TournamentProgress,
  save: (next: TournamentProgress) => Promise<void>,
): HTMLElement {
  const section = element("section", "", "placement-section");
  const heading = element("h2", "Итоговые места");
  heading.id = "placements-heading";
  const table = element("table", "", "placement-table");
  table.setAttribute("aria-labelledby", heading.id);

  const header = table.createTHead().insertRow();
  for (const text of ["Место", "Команда", "Матчи", "Победы", "Очки", "Шайбы"]) {
    const cell = element("th", text);
    cell.scope = "col";
    header.append(cell);
  }

  const calculated = finalPlacements(tournament, state);
  const saved = progress.assignedPlaces ?? {};
  const { effective, available, active, conflicts } = placementAssignments(calculated, saved);
  const status = element("p", "", "muted");
  status.setAttribute("role", "status");
  const totals = teamStatistics(state);
  const teams = tournament.groups.flatMap((group) => group.teams).map((team) => ({
    team,
    places: [...effective.get(team.id)!].sort((a, b) => a - b),
  }));
  teams.sort((a, b) => {
    const first = (places: number[]) =>
      places.length === 0 || places.length === teams.length ? Infinity : places[0];
    return first(a.places) - first(b.places) || a.team.name.localeCompare(b.team.name, "ru");
  });

  const body = table.createTBody();
  for (const { team, places } of teams) {
    const row = body.insertRow();
    const placeCell = row.insertCell();
    const label = placementLabel(places, teams.length);
    const allowed = [...available.get(team.id)!].sort((a, b) => a - b);
    const manual = active.get(team.id);
    const conflict = conflicts.has(team.id);
    if ((allowed.length > 0 && calculated.get(team.id)!.size > 1) || manual !== undefined || conflict) {
      const select = element("select", "", "placement-select");
      select.setAttribute("aria-label", `Итоговое место: ${team.name}`);
      select.title = label === "—" ? "Место не определено" : label;
      const automatic = element("option", manual === undefined ? label : "Авто");
      automatic.value = "";
      select.append(automatic);
      for (const place of allowed) {
        const value = String(place);
        const option = element("option", value);
        option.value = value;
        select.append(option);
      }
      if (conflict) {
        const invalid = element("option", "Сбросить назначение");
        invalid.value = "clear";
        select.append(invalid);
      }
      select.value = manual?.toString() ?? "";
      select.onchange = async () => {
        select.disabled = true;
        const assignedPlaces = { ...saved };
        if (select.value === "" || select.value === "clear") delete assignedPlaces[team.id];
        else assignedPlaces[team.id] = Number(select.value);
        try {
          await save({ ...progress, assignedPlaces });
        } catch (error) {
          status.textContent = error instanceof Error ? error.message : "Не удалось сохранить место.";
          select.value = manual?.toString() ?? "";
          select.disabled = false;
        }
      };
      placeCell.prepend(select);
    } else {
      placeCell.textContent = label;
    }
    const name = element("th", team.name);
    name.scope = "row";
    if (conflict) {
      name.append(element("p", `Назначенное место (${saved[team.id]}-е) противоречит результатам.`, "placement-conflict"));
    }
    row.append(name);
    const stats = totals.get(team.id);
    let goals = String(stats?.goals ?? 0);
    if (stats && stats.matchesWithScore < stats.played) {
      goals = stats.matchesWithScore > 0 ? `≥ ${stats.goals}` : "—";
    }
    for (const value of [stats?.played ?? 0, stats?.wins ?? 0, stats?.points ?? 0, goals]) {
      row.insertCell().textContent = String(value);
    }
    if (team.id === tournament.nikitaTeamId) {
      row.classList.add("nikita-team");
    }
  }

  const scroll = element("div", "", "placement-scroll");
  scroll.tabIndex = 0;
  scroll.setAttribute("role", "region");
  scroll.setAttribute("aria-labelledby", heading.id);
  scroll.append(table);
  section.append(heading, element("p", "Если очки равны, укажите итоговые места по решению судей.", "muted"), status, scroll);
  if ([...totals.values()].some((stats) => stats.matchesWithScore < stats.played)) {
    section.append(element("p", "≥ — сумма по известным счетам. Прочерк — точных счетов пока нет.", "muted"));
  }
  return section;
}

function goalInput(value?: number): HTMLInputElement {
  const input = element("input", "");
  input.type = "text";
  input.autocomplete = "off";
  input.value = value?.toString() ?? "";

  input.inputMode = "numeric";
  return input;
}

function readGoalInput(input: HTMLInputElement): number {
  return /^[0-9]{1,3}$/.test(input.value) ? Number(input.value) : NaN;
}

function goalStepper(input: HTMLInputElement, label: string): HTMLElement {
  const stepper = element("span", "", "goal-stepper");
  const [decrease, increase] = ([["−", -1, "Уменьшить"], ["+", 1, "Добавить"]] as const)
    .map(([sign, delta, action]) => {
      const button = element("button", sign);
      button.type = "button";
      button.setAttribute("aria-label", `${action} шайбу: ${label}`);
      button.onclick = () => {
        const current = readGoalInput(input);
        const next = Math.max(0, Math.min(999, (Number.isNaN(current) ? 0 : current) + delta));
        if (next === current) return;
        input.value = String(next);
        input.dispatchEvent(new Event("input"));
      };
      return button;
    });
  stepper.append(decrease, input, increase);
  return stepper;
}

function scoreKeypad(dialog: HTMLDialogElement, inputs: HTMLInputElement[]) {
  const panel = element("div", "", "score-keypad");
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", "Цифровая панель счёта");
  const landscape = window.matchMedia("(orientation: landscape) and (any-pointer: coarse)");
  let active: HTMLInputElement | undefined;
  let replaceValue = true;

  function select(input: HTMLInputElement | undefined): void {
    active?.classList.remove("score-keypad-active");
    active = input;
    active?.classList.add("score-keypad-active");
    replaceValue = true;
  }

  function update(): void {
    const useKeypad = landscape.matches;
    const available = inputs.filter((input) => !input.disabled);
    if (!useKeypad || !active || active.disabled) select(useKeypad ? available[0] : undefined);
    for (const input of inputs) {
      input.readOnly = useKeypad;
      input.inputMode = useKeypad ? "none" : "numeric";
    }
    panel.hidden = !useKeypad || available.length === 0;
    dialog.classList.toggle("match-dialog-keypad", !panel.hidden);
  }

  for (const key of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "⌫"]) {
    const button = element("button", key);
    button.type = "button";
    if (key === "⌫") button.setAttribute("aria-label", "Удалить последнюю цифру");
    button.addEventListener("click", () => {
      if (!active || active.disabled) return;
      if (key === "⌫") {
        active.value = active.value.slice(0, -1);
      } else {
        const value = replaceValue ? key : active.value + key;
        if (value.length > 3) return;
        active.value = String(Number(value));
      }
      replaceValue = false;
      active.dispatchEvent(new Event("input"));
    });
    panel.append(button);
  }

  for (const input of inputs) {
    const activate = () => {
      if (landscape.matches && active !== input) select(input);
    };
    input.addEventListener("focus", activate);
    input.addEventListener("pointerdown", activate);
  }

  return {
    panel,
    update,
    listen(signal: AbortSignal) {
      landscape.addEventListener("change", () => {
        if (landscape.matches && inputs.some((input) => input === document.activeElement)) {
          dialog.querySelector("h2")?.focus({ preventScroll: true });
        }
        update();
      }, { signal });
    },
  };
}

function openMatchDialog(dialog: HTMLDialogElement, listen: (signal: AbortSignal) => void): void {
  const page = document.documentElement;
  const scrollY = window.scrollY;
  const route = window.location.hash;
  const viewport = window.visualViewport;
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  listen(listeners.signal);

  function updateViewport(): void {
    if (!viewport) return;
    dialog.style.setProperty("--dialog-center-x", `${viewport.offsetLeft + viewport.width / 2}px`);
    dialog.style.setProperty("--dialog-center-y", `${viewport.offsetTop + viewport.height / 2}px`);
    dialog.style.setProperty("--dialog-viewport-width", `${viewport.width}px`);
    dialog.style.setProperty("--dialog-viewport-height", `${viewport.height}px`);
  }

  function unlockPage(): void {
    listeners.abort();
    dialog.remove();
    page.classList.remove("match-dialog-open");
    page.style.removeProperty("--match-page-offset");
    window.scrollTo(0, route === window.location.hash ? scrollY : 0);
  }

  page.style.setProperty("--match-page-offset", `${-scrollY}px`);
  page.classList.add("match-dialog-open");
  document.body.append(dialog);
  updateViewport();
  viewport?.addEventListener("resize", updateViewport, options);
  viewport?.addEventListener("scroll", updateViewport, options);
  dialog.addEventListener("close", unlockPage, options);
  window.addEventListener("hashchange", () => {
    dialog.close();
    unlockPage();
  }, options);

  try {
    dialog.showModal();
  } catch (error) {
    unlockPage();
    throw error;
  }
}

function editScore(
  match: Match, teams: Teams, names: string[], nikitaTeamId: string,
  result: MatchResult | undefined, candidates: { id: string; name: string }[][],
  save: (lineup: Teams, score?: MatchResult) => Promise<boolean>,
): void {
  const dialog = element("dialog", "", "match-dialog");
  const heading = element("h2", match.label);
  heading.id = "score-title";
  heading.tabIndex = -1;
  heading.setAttribute("autofocus", "");
  dialog.setAttribute("aria-labelledby", heading.id);
  const form = element("form", "");
  const scoreFields = element("fieldset", "", "match-score-fields");
  form.append(scoreFields);
  let pickedOutcome = result?.outcome;
  let scoreEdited = false;
  let personalGoalsEdited = false;
  const outcomeButtons: HTMLButtonElement[] = [];

  function outcomeButton(text: string, outcome: MatchOutcome): HTMLButtonElement {
    const button = element("button", text, "match-outcome-button");
    button.type = "button";
    button.onclick = () => {
      pickedOutcome = pickedOutcome === outcome ? undefined : outcome;
      updateFields();
    };
    outcomeButtons.push(button);
    return button;
  }

  const selectors: (HTMLSelectElement | undefined)[] = [];
  const inputs = ([0, 1] as const).map((side) => {
    const input = goalInput(result?.goals?.[side] ?? 0);
    const inputLabel = `Шайбы команды ${side + 1}`;
    input.setAttribute("aria-label", inputLabel);
    input.addEventListener("input", () => {
      scoreEdited = true;
      pickedOutcome = undefined;
      updateFields();
    });
    const row = element("div", "", "match-goal-field");
    if (candidates[side].length) {
      const select = element("select", "");
      select.setAttribute("aria-label", `Команда ${side + 1}`);
      const unknown = element("option", "Пока неизвестна");
      unknown.value = "";
      select.append(unknown);
      for (const candidate of candidates[side]) {
        const option = element("option", candidate.name);
        option.value = candidate.id;
        select.append(option);
      }
      select.value = teams[side] ?? "";
      selectors[side] = select;
      row.append(select);
    } else {
      row.append(element("span", names[side]));
    }
    const controls = element("span", "", "match-goal-controls");
    controls.append(goalStepper(input, inputLabel), outcomeButton("Победа", side));
    row.append(controls);
    scoreFields.append(row);
    return input;
  });
  const drawButton = outcomeButton("Ничья", "draw");
  drawButton.classList.add("match-draw-button");
  form.append(drawButton);
  const nikitaLabel = element("div", "", "match-goal-field");
  const nikitaGoals = goalInput(result?.nikitaGoals ?? 0);
  nikitaGoals.setAttribute("aria-label", "Шайбы Никиты");
  nikitaGoals.addEventListener("input", () => { personalGoalsEdited = true; });
  nikitaLabel.append(element("span", "Шайбы Никиты"), goalStepper(nikitaGoals, "Никита"));
  form.append(nikitaLabel);

  function selectedTeams(): Teams {
    return [
      selectors[0] ? selectors[0].value || null : teams[0],
      selectors[1] ? selectors[1].value || null : teams[1],
    ];
  }

  const keypad = scoreKeypad(dialog, [...inputs, nikitaGoals]);

  function updateFields(): void {
    const current = selectedTeams();
    const includesNikita = current.includes(nikitaTeamId);
    for (const side of [0, 1] as const) {
      const other = current[1 - side];
      const select = selectors[side];
      if (select) {
        for (const option of Array.from(select.options)) {
          option.disabled = option.value !== "" && option.value === other;
        }
      }
      const name = select?.value ? select.selectedOptions[0]?.textContent : teams[side] ? names[side] : "";
      outcomeButtons[side].setAttribute("aria-label", name ? `Победа: ${name}` : `Победа команды ${side + 1}`);
    }
    ([0, 1, "draw"] as const).forEach((outcome, index) => {
      const button = outcomeButtons[index];
      button.setAttribute("aria-pressed", String(pickedOutcome === outcome));
    });
    nikitaLabel.hidden = nikitaGoals.disabled = !includesNikita;
    keypad.update();
  }
  selectors.forEach((select) => select?.addEventListener("change", updateFields));
  updateFields();

  const status = element("p", "");
  status.setAttribute("role", "alert");
  const submit = element("button", "Сохранить", "match-action match-save");
  submit.type = "submit";
  const cancel = element("button", "Отмена", "match-action");
  cancel.type = "button";
  cancel.onclick = () => dialog.close();
  const actions = element("div", "", "match-dialog-actions");
  actions.append(cancel, submit);
  form.append(status, actions);
  const content = element("div", "", "match-dialog-content");
  content.append(form, keypad.panel);
  dialog.append(heading, content);

  dialog.setAttribute("closedby", "any");
  if (!Reflect.has(dialog, "closedBy")) {
    let backdropPress: PointerEvent | undefined;
    function isBackdrop(event: PointerEvent): boolean {
      const bounds = dialog.getBoundingClientRect();
      return event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom;
    }
    dialog.addEventListener("pointerdown", (event) => {
      if (event.isPrimary && event.button === 0) {
        backdropPress = isBackdrop(event) ? event : undefined;
      }
    });
    dialog.addEventListener("pointerup", (event) => {
      const start = backdropPress;
      if (!start || start.pointerId !== event.pointerId) return;
      backdropPress = undefined;
      const distance = Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY);
      if (distance < 12 && isBackdrop(event) && !submit.disabled) dialog.close();
    });
    dialog.addEventListener("pointercancel", () => { backdropPress = undefined; });
  }

  dialog.addEventListener("cancel", (event) => {
    if (submit.disabled) event.preventDefault();
  });
  form.onsubmit = async (event) => {
    event.preventDefault();
    submit.disabled = true;
    cancel.disabled = true;
    try {
      const savedTeams = selectedTeams();
      if (savedTeams[0] && savedTeams[0] === savedTeams[1]) {
        throw new Error("Выберите две разные команды.");
      }
      const lineup: Teams = [selectors[0]?.value || null, selectors[1]?.value || null];
      if (pickedOutcome !== undefined) {
        if (await save(lineup, { matchId: match.id, teams: savedTeams, outcome: pickedOutcome })) dialog.close();
        return;
      }

      const emptyGoals = inputs.filter((input) => input.value === "").length;
      if (emptyGoals === 1) throw new Error("Заполните оба поля счёта или оставьте оба пустыми.");
      if (emptyGoals === 2 ||
        (!result?.goals && !scoreEdited && !personalGoalsEdited)) {
        if (await save(lineup)) dialog.close();
        return;
      }

      const goals = [readGoalInput(inputs[0]), readGoalInput(inputs[1])] as const;
      if (goals.some(Number.isNaN)) {
        throw new Error("Укажите целое число шайб от 0 до 999.");
      }
      const score: MatchResult = { matchId: match.id, teams: savedTeams, goals };
      if (!nikitaGoals.disabled && nikitaGoals.value !== "" &&
        (personalGoalsEdited || result?.nikitaGoals !== undefined)) {
        score.nikitaGoals = readGoalInput(nikitaGoals);
      }
      if (await save(lineup, score)) dialog.close();
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Не удалось сохранить счёт.";
    } finally {
      submit.disabled = false;
      cancel.disabled = false;
    }
  };
  openMatchDialog(dialog, keypad.listen);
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
        const teamsOpen = container.querySelector<HTMLDetailsElement>(".tournament-teams")?.open ?? false;
        container.replaceChildren();
        showTournament(container, tournament, progress, async (next) => {
          await saveTournamentProgress(tournament.id, progress, next);
          if (id === renderId) await render();
        }, teamsOpen);
        const scroll = container.querySelector(".schedule-scroll");
        if (scroll) scroll.scrollLeft = horizontalScroll;
      } catch {
        if (id !== renderId) return;
        container.replaceChildren();
        showCatalog(container, false);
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
