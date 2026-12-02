# AUCAA Printed Report Data Inventory

## Purpose and scope

This is a data dictionary for an AI agent creating custom printed reports. It describes fields and calculations implemented in the application and database schema; it does not contain live database values. The primary report scope is one league and its teams, players, games, and basketball statistics.

Use the league ID as the scope key and display the league name and season on every report. Treat missing values as “Not recorded” rather than inventing values. Do not read secrets from `.env` or include credentials, tokens, or internal identifiers in printed output.

## Report generation

The Reports screen now generates server-side PDF files from selectable templates. The six supplied visual templates map to:

| Template | Scope and principal content |
|---|---|
| League Overview | League summary, game counts by all six statuses, verified roster sizes by team |
| Standings | Completed-game records, rank, GP/W/L, win percentage, PF/PA, differential, average points |
| Player Statistics | League-wide or selected-team verified player leaders and season averages |
| Player Report: Summary and Charts | One verified player; season summary, performance charts, shooting percentages, points by source |
| Player Report: Box Score Detail | One verified player; totals/averages, appearances, double/triple-doubles, game log |
| Schedule and Results | All statuses or a selected status; optional dates, scores, venue, round/stage, winner |

Additional applicable templates:

| Template | Scope and principal content |
|---|---|
| Team Report | One team; completed-game record and verified roster player averages |
| Game Box Score | One selected game; recorded box score by player/team |
| Tournament Bracket | League tournament games by round/slot/stage, score, status, and winner |

The UI also offers optional start/end dates on applicable reports, a team filter for player-statistics, a required team then player selector for individual reports, and a required game selector for a game box score. Season-wide choices cover all teams in the selected league. Report options are fetched from `/api/reports/pdf/options/:leagueId`; generated PDFs use `/api/reports/pdf/:type/:leagueId`.

Relevant implementation: [reportPdfs.js](aucaa-backend/routes/reportPdfs.js), [reportPdf.js](aucaa-backend/services/reportPdf.js), and [Reports.jsx](src/pages/Reports.jsx).

PDFs use AES-256 encryption with a per-file random owner password, static text/vector content, and no editable form fields. Standard PDF-reader permissions restrict editing, copying, annotation, and document assembly while allowing high-resolution printing and accessibility. These reader permissions are not tamper-proof: a sufficiently capable third-party tool can still alter a downloaded PDF. The original CSV/plain-text endpoints in [reports.js](aucaa-backend/routes/reports.js) remain for compatibility, but the Reports screen no longer uses them.

## Data available for reports

### League

Source table: `leagues`; API: `/api/leagues`.

| Field | Meaning |
|---|---|
| `name` | League name |
| `season` | Season label; may be empty |
| `status` | `upcoming`, `active`, or `completed` |
| `format` | `elimination` or `round_robin` |
| `created_at` | Record creation time (schema field) |

### Team

Source table: `teams`; API: `/api/teams`.

| Field | Meaning |
|---|---|
| `team_name` | Display name |
| `division` | Division; defaults to `Open` |
| `coach_id` | Linked coach account ID; resolve to a coach name only if needed and authorized |
| `created_at` | Record creation time |
| League relationship | Team belongs to a league through `league_id` |

Team-level stats available from standings and team leader queries include games played, wins, losses, points for/against, point differential, win percentage, average points scored per game, and team shooting percentages/three-pointers plus rebounds, assists, steals, and blocks per game.

### Player and roster

Source table: `players`; APIs: `/api/players`, `/api/teams/:teamId/roster`, `/api/players/:playerId/stats`.

| Field group | Available fields |
|---|---|
| Public roster identity | `name`, `jersey_number`, `position`, `profile_picture` |
| Roster association | Team and league |
| Registration/verification | `verification_status` (`pending`, `verified`, `rejected`), `verified_at`, `created_at` |
| Profile/demographic | `date_of_birth`, `height`, `weight`, `region`, `province`, `city`, `barangay` |
| Sensitive/operational | `student_id`, `user_id`, and barangay latitude/longitude/place ID |

Default printed player/roster reports should use public roster identity and team association only. Do not include student IDs, account IDs, date of birth, precise coordinates/place IDs, or other sensitive profile fields unless the report is explicitly authorized for that purpose. Player-stat leaderboards require `verification_status = verified`; the existing player export does not apply that filter.

### Game and tournament

Source table: `games`; APIs: `/api/games`, `/api/bracket/:league_id`.

| Field | Meaning |
|---|---|
| Teams and scores | `home_team_id`, `away_team_id`, `home_score`, `away_score` |
| Schedule/location | `scheduled_time`, `venue`, `live_link` |
| State/progress | `status`, `current_quarter`, `ended_at`, `archived_at` |
| Tournament | `bracket_id`, `bracket_round`, `bracket_slot`, `bracket_stage`, `winner_team_id`, `next_game_id`, `next_game_side` |
| Record metadata | `created_at` |

Game `status` values: `upcoming`, `live`, `halftime`, `completed`, `forfeited`, `canceled`. The game list can also be associated with division and league name through the two teams and league.

Bracket records track league, bracket size, creator, creation time, and soft-deletion time. Bracket audit records track action, user, note, league/bracket association, and time. Include tournament round/stage and winner in tournament reports when populated.

### Per-player, per-game box score

Source table: `player_stats`; one player can have a row for a game. `played` is an appearance marker (0/1). A canceled game can also have held stats in `canceled_game_player_stats`; a cancellation record stores the score and quarter when canceled, who canceled/confirmed it, and timestamps.

| Category | Stored fields |
|---|---|
| Scoring | `points` |
| Field goals | `field_goals_made`, `field_goals_attempted` |
| Three-pointers | `three_pointers_made`, `three_pointers_attempted` |
| Free throws | `free_throws_made`, `free_throws_attempted` |
| Rebounds | `offensive_rebounds`, `defensive_rebounds`, `rebounds` |
| Other box score | `assists`, `turnovers`, `steals`, `blocks`, `fouls` |
| Appearance/record | `played`, `created_at` (regular `player_stats`) |

Made/missed shot events update attempts and makes; made two-pointers, three-pointers, and free throws add 2, 3, and 1 point respectively. Offensive and defensive rebounds are also reflected in the total rebound count. Do not present minutes, plus/minus, or fantasy points: the system does not track those.

### Derived player statistics

The system calculates these from recorded game box scores:

- Per-game averages: PPG, FGM, FGA, 3PM, 3PA, FTM, FTA, OREB, DREB, RPG, APG, TOV, SPG, BPG, and personal fouls per game.
- Shooting percentages: FG%, 3P%, FT% = makes divided by attempts × 100.
- Season totals: points, rebounds, assists, steals, blocks, fouls, turnovers.
- `DD2` / double-double and `TD3` / triple-double counts. For each game, the implementation checks whether at least two or three of points, rebounds, assists, steals, and blocks reached 10.
- Leaderboard categories: points, rebounds, assists, steals, and blocks; up to 10 players ordered by the selected average.

Use one aggregated row per player per game before computing totals/averages, to avoid duplicate stat rows inflating games played or box-score values. For per-game averages, divide by appearances (`played`), not the number of records. Show percentages with a `%` sign and keep the number of decimal places consistent (the current exports generally use one decimal).

### Standings and ranking

Canonical standings source: `standings_view` and `/api/standings/:leagueId`.

- Games played = wins + losses.
- Win percentage = wins / completed games (rounded to three decimals in the view).
- Point differential = points for − points against.
- Rank order: wins descending, point differential descending, points for descending, points against ascending, then team name ascending.
- Average points = points for / games played (one decimal).
- Standings calculations use games with status `completed`.

Tie-breaker games can be created for teams tied across the primary standings metrics. Label these distinctly if they are present in a schedule or tournament report.

### Announcements and operational counts (optional)

Announcements track title, message, type (`general`, `schedule`, `live`, `important`), author, and creation time. These are editorial content, not game statistics.

Other audit records include game log entries (`game_id`, `team_id`, optional `player_id`, `action_type`, `description`, timestamp), bracket audit entries (action, optional note, user/league/bracket association, timestamp), and administrative activity entries (user, action, timestamp). These are useful for authorized operational/audit reports, not ordinary public reports.

User accounts track username, email, role (`admin`, `league_manager`, `player`, `coach`, `fan`), account status (`pending`, `approved`, `rejected`), email-verification time, parent-account association, and creation time. Registration codes track role, parent account, whether used, and creation time. The admin dashboard calculates global counts: approved users, teams, verified players, games, live games, pending users, and unused registration codes. These counts are not inherently league-scoped and should only be included in an administrative report.

Never print registration-code values, authentication/session data, password-reset data, email-verification tokens, or password hashes. For account reports, prefer aggregate counts grouped by role/status over personal account details.

## Important current-query behavior to account for

1. The existing **standings export** counts wins/losses only for completed games, but its points-for/against sums are not restricted to completed games. The canonical standings view does restrict all standings values to completed games. For a custom report, use the canonical completed-game definition consistently.
2. The existing **player statistics export** includes completed games and canceled games only when cancellation is confirmed. It groups stat rows by player/game, and its player population is not restricted to verified players.
3. The existing **game export** includes only `completed`, `live`, and `halftime` games. It omits `upcoming`, `forfeited`, and `canceled` games. For a schedule or full audit report, query those statuses deliberately.
4. The **league overview** counts all games in the total, but only separately labels completed, upcoming, and live/halftime games. Forfeited and canceled games therefore have no dedicated bucket in that export.
5. Some pages and endpoints use different game scopes for statistics. Select and document one policy for completed, forfeited, canceled, and confirmed-cancellation data before comparing totals across reports.
6. Scores, quarter, and player box scores can be live/in-progress values. Clearly label an in-progress report with its generated timestamp and game status; do not describe it as final.

## Suggested printed report template

```text
AUCAA | [REPORT TITLE]
League: [league name]     Season: [season]
League status/format: [status] / [format]
Report period: [start – end, or “Season to date”]
Generated: [date and time, including timezone]
Data scope: [included game statuses and player verification policy]

SUMMARY
[Key counts or headline stats]

DETAILS
[Table with clear headings, units, and consistent ordering]

NOTES
[Definition of averages/percentages; missing-data notes; exclusions]
```

Recommended section choices: league summary; standings; team comparison; player leaderboard/box scores; game schedule/results; bracket progression. Keep identifiers and sensitive profile/account information out of public-facing printouts. Include a legend for abbreviations such as GP, PTS, FG, 3P, FT, OREB, DREB, REB, AST, TOV, STL, BLK, PF, DD2, and TD3.

## Source map for future implementation

- Database schema and standings view: [setup.sql](aucaa-backend/config/setup.sql)
- Existing exports: [reports.js](aucaa-backend/routes/reports.js)
- Canonical standings and tie-breakers: [standings.js](aucaa-backend/routes/standings.js)
- Player stats and leaders: [players.js](aucaa-backend/routes/players.js)
- Team stats and roster: [teams.js](aucaa-backend/routes/teams.js)
- Game lifecycle and scoring: [games.js](aucaa-backend/routes/games.js)
- Bracket data: [bracket.js](aucaa-backend/routes/bracket.js)
- Box-score event rules: [playerStatEvents.js](aucaa-backend/services/playerStatEvents.js)
