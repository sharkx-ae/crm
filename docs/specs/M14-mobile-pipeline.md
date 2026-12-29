# M14 · Pipeline in the app

Owner: M (mobile) · Branch: `app-changes` · Parent: [M13](M13-mobile-menu-and-shared-rules.md) (shared rules apply) · Web specs: [F8a](F8a-stages-kanban.md), [R11](R11-pipeline-ui.md) · Tracker: none

**Requested on 2026-12-27.** Status: S1 to S3 built on `app-changes` on 2026-12-27; not run on a device. This answers question 3 of M10.

## Goal

Staff see the leads in each pipeline stage and move a lead to another stage with two taps.

**Who:** super admin and managers (`pipeline.manage` for the board, `lead.update` for a move, as on the web). A client user has no Pipeline row, and the api answers 403.

## S1 · Phone routes

| Route | Answers |
|---|---|
| `GET /m/v1/projects/:projectId/pipeline?from&to&source&status` | `boardResponse`: every stage with its total and its newest 50 cards |
| `POST /m/v1/projects/:projectId/leads/:leadId/stage` | `moveLeadStageResponse`, one audit row |

The routes that change the stages themselves are in M17 S5.

**Done when**
- [x] Parity and coverage tests pass. A client user gets 403, and a lead of another client project gets 404.

## S2 · The board as one stage at a time

A phone shows one column, not a sideways board.

- **Where:** Menu, Workspace, **Pipeline**. A pushed screen, `/pipeline`.
- **Stage chips** in a sideways row under the header, in the order of the pipeline, each with its total: "Contacted 12". Opens on the first stage that has leads. The chosen chip scrolls into view.
- Below it, that stage's leads as `LeadCard` from M10 S4, with the owner's name or "Unassigned". A tap opens the existing lead screen.
- Swiping sideways on the list goes to the next stage. The chips do the same for anyone who cannot swipe.
- The api sends at most 50 cards per stage. When there are more, the list ends with "+{n} more", as on the web.
- **Filters** button with the number of active filters. The sheet has received dates, source and status. Dates are days in the client project's time zone. "Clear filters" resets them.
- Pull to refresh. The board also reloads when the screen comes back into view.

**States:** "No leads in this stage"; "No leads yet" for an empty board; "No leads match these filters" with Clear filters.

**Done when**
- [ ] Stages, totals and cards match the web for the same filters.
- [ ] A stage with 200 leads scrolls smoothly and says how many are not shown.
- [ ] A stage name of 40 characters does not break the chips at the largest text size.

## S3 · Move a lead

- Each card has a **Move to** button (48 pt), apart from the tap that opens the lead. The same button is on the lead's own screen **when it was opened from Pipeline**. Opened from anywhere else it is not shown: the lead's answer does not say which stage the lead is in, so nothing could be ticked.
- It opens a sheet with all stages, the current one ticked. A tap on another stage moves the lead and closes the sheet. A tap on the current one just closes it.
- The card leaves the list at once, both totals change, and a toast says "Moved to {stage}. Status unchanged."
- If it fails, the card returns to its place and a notice explains why.
- If the stage was deleted meanwhile, reload the board and say "That stage no longer exists."
- Moving never changes MQL, SQL or Not qualified.

No dragging in this version. It fights with scrolling on a phone and does not work with a screen reader.

**Done when**
- [ ] A move in the app shows on the web board and in the lead's activity, and the other way round after a refresh.
- [x] A failed move leaves the card and both totals as they were.
- [ ] A screen reader user can move a lead and hears the result.

## Tests

- Unit: which stage opens first, totals after a move and after a failed move, filter dates across midnight in the project's time zone.
- Maestro: open Pipeline, move a lead, open it, check its activity.
- By hand: 20 stages, one stage, a stage with more than 50 leads.

## Out of scope

Dragging cards, moving several leads at once, creating a lead from the board, and showing more than 50 cards per stage (the api has no paging for it; the web has the same limit).
