import { remainingNikitaMatchIds } from "./next-match.js";
import { arctic } from "./arctic.js";
import { ekids } from "./ekids.js";
import type { Match, Participant, Tournament } from "./model.js";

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

function showTournament(container: HTMLElement, tournament: Tournament): void {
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
      item.append(element("strong", team.name), element("span", team.city, "muted"));
      if (team.id === tournament.nikitaTeamId) {
        item.append(element("span", "Команда Никиты", "nikita-team"));
      }
      teams.append(item);
    }
    section.append(element("h3", `Группа ${group.id}`), teams);
    groups.append(section);
  }

  const scheduleHeading = element("h2", "Расписание игр");
  scheduleHeading.id = "schedule-heading";
  container.append(groups, scheduleHeading, scheduleTable(tournament));
}

function scheduleTable(tournament: Tournament): HTMLElement {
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
    const timeCell = element("th", time, "schedule-time");
    timeCell.scope = "row";
    row.append(timeCell);
    for (const rink of rinks) {
      const match = slot.get(rink);
      const cell = row.insertCell();
      if (!match) {
        cell.textContent = "—";
        continue;
      }

      cell.append(element("p", match.label, "schedule-stage"));
      for (const participant of match.participants) {
        const name = element("div", participantName(tournament, participant));
        if (participant.kind === "team" && participant.teamId === tournament.nikitaTeamId) {
          cell.dataset.nikitaMatch = match.id;
          name.classList.add("nikita-match-team");
        }
        cell.append(name);
      }
    }
  }

  scroll.append(table);
  return scroll;
}

export function mountTournaments(container: HTMLElement): void {
  let tournament: Tournament | undefined;

  function updateMatchHighlights(): void {
    if (!tournament) return;
    const [next, ...later] = remainingNikitaMatchIds(tournament, new Date());
    for (const cell of Array.from(container.querySelectorAll<HTMLElement>("[data-nikita-match]"))) {
      const matchId = cell.dataset.nikitaMatch!;
      cell.classList.toggle("nikita-next-match", matchId === next);
      cell.classList.toggle("nikita-later-match", later.includes(matchId));
    }
  }

  function render(): void {
    tournament = tournaments.find((item) => `#${item.id}` === window.location.hash);
    container.replaceChildren();
    if (tournament) {
      showTournament(container, tournament);
      updateMatchHighlights();
    } else {
      showCatalog(container);
    }
    document.title = tournament?.name ?? "Хоккейные турниры Никиты";
  }

  render();
  window.setInterval(updateMatchHighlights, 15_000);
  document.addEventListener("visibilitychange", updateMatchHighlights);
  window.addEventListener("hashchange", () => {
    render();
    const heading = container.querySelector("h1");
    heading?.setAttribute("tabindex", "-1");
    heading?.focus();
    window.scrollTo(0, 0);
  });
}
