---
name: Folio
description: A one-person client workspace, set as a rapid log.
colors:
  ink: "#16181d"
  ink-2: "#3b404b"
  muted: "#5f6571"
  faint: "#6f7581"
  line: "#e7e9ed"
  line-strong: "#d2d6dd"
  sheet: "#ffffff"
  rail: "#f3f4f6"
  dot: "#d3d7de"
  hover: "#f5f6f8"
  marker: "#0f7b5f"
  marker-ink: "#0b6650"
  marker-soft: "#e4f2ed"
  problem: "#c2410c"
  problem-soft: "#fdf1ea"
  scrim: "rgb(22 24 29 / .42)"
  on-ink: "#ffffff"
  ink-hover: "#2d313a"
  rail-hover: "#e9ebef"
typography:
  headline:
    fontFamily: "Public Sans Variable, Public Sans, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 750
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  title-lg:
    fontFamily: "Public Sans Variable, Public Sans, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.3
  title:
    fontFamily: "Public Sans Variable, Public Sans, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body-strong:
    fontFamily: "Public Sans Variable, Public Sans, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.35
  body:
    fontFamily: "Public Sans Variable, Public Sans, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Public Sans Variable, Public Sans, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.45
  caption:
    fontFamily: "Public Sans Variable, Public Sans, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.45
rounded:
  r: "6px"
  r-lg: "10px"
spacing:
  s-1: "4px"
  s-2: "8px"
  s-3: "12px"
  s-4: "16px"
  s-5: "24px"
  s-6: "32px"
  s-7: "48px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.on-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.r}"
    padding: "0 12px"
    height: "32px"
  button-primary-hover:
    backgroundColor: "{colors.ink-hover}"
  button-outline:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.r}"
    padding: "0 12px"
    height: "32px"
  button-outline-hover:
    backgroundColor: "{colors.hover}"
  button-text:
    textColor: "{colors.ink-2}"
    typography: "{typography.label}"
    height: "28px"
  input:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.r}"
    padding: "6px 10px"
    height: "34px"
  input-disabled:
    backgroundColor: "{colors.rail}"
    textColor: "{colors.muted}"
  segmented:
    backgroundColor: "{colors.rail}"
    rounded: "{rounded.r}"
    padding: "2px"
  segmented-selected:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ink}"
  nav-item:
    backgroundColor: "{colors.rail}"
    textColor: "{colors.ink-2}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.r}"
    padding: "0 10px"
    height: "34px"
  nav-item-hover:
    backgroundColor: "{colors.rail-hover}"
    textColor: "{colors.ink}"
  nav-item-active:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.on-ink}"
  log-row:
    typography: "{typography.body}"
    padding: "4px 8px"
    height: "44px"
  log-row-hover:
    backgroundColor: "{colors.hover}"
  notice:
    backgroundColor: "{colors.marker-soft}"
    textColor: "{colors.marker-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.r}"
  dialog:
    backgroundColor: "{colors.sheet}"
    rounded: "{rounded.r-lg}"
    width: "460px"
---

# Design System: Folio

## Overview

**Creative North Star: "The Rapid Log"**

Folio reads like a bullet-journal page kept by someone who works for themselves. Each request, meeting and payment is one line on a white sheet. A small drawn signifier opens the line and says what the item is and who holds it. Next comes the title with its client underneath, then a right-aligned tabular date and, where there is one, a single action. The screen is meant to be read top to bottom in one pass, so it is dense and evenly set, and hairline rules do the work that boxes do in most dashboards.

The palette is near-monochrome ink on white, with a cool-grey rail carrying a faint dot grid. Two colours have jobs. Marker green means yours, selected or in focus. Burnt orange means a problem. Type is one variable family on a fixed stepped scale, and the weights do the ranking. The world turns down the category default of stat cards, coloured status pills and a big-number hero. Figures sit inline as text, and status is carried by the signifier and the words.

(The North Star and voice come from the shipped direction contract. They were not re-asked in this pass.)

**Key Characteristics:**
- Signifier-led log rows on a white sheet, separated by dashed hairlines.
- An ink rule under each section heading, with the count on the right.
- Ink-black primary buttons, outline secondaries and underlined text buttons.
- One green for ownership, selection and focus. One orange for problems.
- One family (Public Sans Variable), six sizes and half-step weights (550, 650, 750).
- Flat sheet. Only things that float (the menu and dialogs) cast a shadow.

## Colors

Cool ink on white, with two colours that each have a job.

### Primary
- **Marker Green** (marker): the colour of yours, selected and focus. It fills the default signifiers (task dot, chevron, arrow-in, coin), the focus ring and input focus border, the text caret, the wordmark's full stop, the active tab icon on phones, the selected day in the calendar, and progress and Gantt bars that are on track.
- **Marker Ink** (marker-ink): a deeper green for text that sits on green, such as links, notice text and phone-calendar counts.
- **Marker Wash** (marker-soft): selection highlight, the input focus halo, the notice banner and the chosen day on the phone calendar.

### Secondary
- **Burnt Orange** (problem): for problems only. That means overdue dates, late calendar items, overdue bars, error text and destructive actions.
- **Orange Wash** (problem-soft): a tint behind problem notes.

### Neutral
- **Ink** (ink): body text, headings, primary buttons, the active nav item, today's date marker and the rule under each section heading.
- **Ink Hover** (ink-hover): hover and open state for ink buttons.
- **Second Ink** (ink-2): nav labels, form labels and text buttons.
- **Muted** (muted): row subtitles, dates, counts, captions and empty-state copy.
- **Faint** (faint): placeholders, the waiting and done signifiers, past-day text and the hover border on outlines. Use it on the white sheet only.
- **Sheet** (sheet): the page ground, inputs, outline buttons, dialogs and menus.
- **Rail** (rail): the side rail, segmented-control trough, disabled inputs, past and outside calendar days, and tinted inline form panels.
- **Rail Hover** (rail-hover): hover on rail nav items.
- **Hover** (hover): row and menu-item hover on the sheet.
- **Dot** (dot): the 1px dot grid on the rail (16px pitch).
- **Hairline** (line): structural dividers, frames around the calendar and Gantt, and dialog header and footer rules.
- **Strong Hairline** (line-strong): input and outline borders, dashed log-row rules and text-button underlines.
- **Scrim** (scrim): the dialog backdrop.
- **On Ink** (on-ink): text on ink fills.

### Named Rules
**The Two Jobs Rule.** Green means yours, selected or focused, and progress that is on track. Orange means something is wrong, late or destructive. Neither colour is used to decorate, and neither one stands in for the other.

**The Ink Leads Rule.** Primary actions are ink, not green. Green is never used as a button fill.

## Typography

**Display Font:** none. The largest role is the page headline.
**Body Font:** Public Sans Variable (with Public Sans, system-ui, sans-serif), self-hosted.
**Label/Mono Font:** same family. Numbers use `font-variant-numeric: tabular-nums`.

**Character:** a plain, civic grotesque used in one family across the whole product. Size steps stay small, and weight carries the hierarchy: 750 for page titles, 700 for section heads, 600 to 650 for row titles and controls, and 400 for supporting text.

### Hierarchy
- **Headline** (750, 1.75rem, 1.15, -0.02em): the page H1 in the masthead (client name or page name), with balanced wrapping. On phones it drops to 1.5rem.
- **Title Large** (700, 1.25rem): calendar period titles and the auth form heading.
- **Title** (700, 1rem, 1.3, -0.01em): section headings over a log, dialog titles, inline figure values and portal request titles.
- **Body Strong** (600, 0.875rem): row titles, nav items and h3.
- **Body** (400, 0.875rem, 1.45): the base size for all copy and inputs.
- **Label** (600 to 650, 0.8125rem): buttons, form labels, row subtitles, dates and counts.
- **Caption** (400 to 650, 0.75rem): the signifier legend, nav counts, calendar weekday names and chips, and activity timestamps.
- **Wordmark** (800, -0.03em, "Folio" followed by a green full stop): an identity mark that sits outside the ramp.

### Named Rules
**The Fixed Steps Rule.** Use only the six steps: 12, 13, 14, 16, 20 and 28px. Change weight before you change size.

**The Tabular Figures Rule.** Every date, time, amount and count is set in tabular figures so that columns line up.

## Layout

The desktop shell is a 208px rail plus a fluid workspace. The rail is sticky and full height. It holds the wordmark, five nav items (with counts where they apply), and booking settings and sign-out at the foot. Workspace padding is 24px at the top, 32px at the sides and 48px at the bottom. The masthead sets the H1 and its meta line on a shared baseline, puts New on the right, and ends with a hairline. Pages start 24px below it.

Today and client detail are two-column. The main log column is fluid. The aside is `minmax(280px, 360px)` on Today and `minmax(260px, 340px)` on client detail. Column gaps are 48px, row gaps are 32px, and aside sections are spaced 32px apart. Below 1100px these pages collapse to one column. At 760px and below, the rail becomes a sticky top bar (wordmark, settings, sign out) and a fixed bottom tab bar (icon over label, with the active icon in green), and the workspace padding drops to 16px. New stays in the masthead at every size.

Spacing follows a 4px-based scale (4, 8, 12, 16, 24, 32, 48). The fixed control height is 32px. Log rows are 44 to 46px tall with 4px by 8px padding, and lines in the aside are about 42px.

**The One Pass Rule.** A row reads left to right in this order: signifier, title over subtitle, right-aligned date, then at most one action. Don't add a second line of controls to a row. An expanded review opens under the row instead.

## Elevation & Depth

The sheet is flat. Depth comes from tone: the rail is grey and the sheet is white, past days are rail-tinted, and hover is a pale wash. Hairlines separate things. Shadow appears only on surfaces that float above the sheet.

### Shadow Vocabulary
- **Pop** (`box-shadow: 0 8px 24px rgb(22 24 29 / .12), 0 1px 3px rgb(22 24 29 / .08)`): the New menu and dialogs.
- **Focus halo** (`box-shadow: 0 0 0 3px` marker-soft): focused inputs, together with a marker border.
- **Selection inset** (`inset 0 -2px 0` marker on week heads, `inset 0 0 0 2px` marker on month cells): a drawn selection mark, not elevation.

### Named Rules
**The Float-Only Shadow Rule.** If a surface does not float above the sheet, it gets no shadow. Rows, panels, figures and calendar grids stay flat.

## Shapes

Corners are small and consistent: 6px on controls, inputs, nav items, notices and inline panels, and 10px on floating or framing surfaces (dialogs, the New menu, calendar grids, the Gantt frame and money form panels). Borders are 1px. Log rows are separated by a dashed strong hairline. The rule under a section heading is solid ink. Structural dividers are solid in the line colour. Signifiers and icons share one SVG stroke family on a 24px viewBox with round caps and joins. Nav icons use a 1.75 stroke and signifiers a 2.25 stroke. The task dot is the only filled mark.

## Components

### Buttons
Quiet and decisive. Ink carries the weight.
- **Shape:** gently squared (r, 6px). Height is 32px with 12px horizontal padding and 650 weight at the label size.
- **Primary:** an ink fill with white text. Use one per decision point: New, Review, Approve and Send.
- **Hover / Focus:** the primary darkens to ink-hover. The outline gets a hover wash and its border shifts to faint. Both press down 1px when active. Focus is a 2px marker outline offset by 2px. Transitions run for .15s on the shared ease-out curve.
- **Outline:** sheet fill with a strong hairline border and ink text. Use it for row actions (Mark done, Follow up, Mark received) and secondary choices. Inside rows its height drops to 28px.
- **Text button / link:** second-ink text with an underline in line-strong, 28px tall. The underline takes the text colour on hover. The `danger` modifier turns the text orange.

### Segmented control
- **Style:** a rail trough with a strong hairline border, 2px padding and 2px gaps. Segments are 26px tall in muted label text.
- **State:** the selected segment lifts to a sheet fill with ink text and a 1px soft shadow. It is driven by `aria-pressed` or `.selected`.

### Inputs / Fields
- **Style:** sheet fill, strong hairline border, 6px radius, 34px tall and 6px by 10px padding, at body size. Textareas start at 84px. Selects use a drawn chevron. Placeholders are faint.
- **Focus:** the border turns marker and a 3px marker-soft halo appears. The caret is marker.
- **Hover / Disabled:** the border shifts to faint on hover. Disabled and read-only fields take the rail fill and muted text.
- **Labels:** stacked above the control with a 6px gap, at label size in second ink.

### Navigation
- **Rail:** a grey rail with a 1px dot grid. Nav items are 34px tall with 6px radius, an 18px icon, a 600-weight label and an optional muted caption count on the right.
- **States:** hover takes rail-hover and ink text. The active item is a solid ink fill with white text and its count at 72% white, and it carries `aria-current="page"`.
- **Phone:** a bottom tab bar with icon over label. The active tab has ink text and a green icon. Counts sit at the top right of the icon.

### Signifier log row (signature)
The house component. The task dot means yours to do. The dash means waiting on the other side. The chevron means a follow-up is due. The open circle is a meeting, the arrow-in is a submission to review and the coin is a payment. The cross means done or canceled. One helper decides which signifier an item gets, and it depends on who is viewing, so the client portal shows the same item from the other side.
- **Grid:** 20px signifier, a fluid title and subtitle (both truncated), then a right-aligned status. Today adds an action column of 8.5rem.
- **Colour by signifier:** most signifiers are marker. Event is ink, and waiting and done are faint. Done rows mute their title.
- **Rule:** a dashed strong hairline under each row, with a hover wash on interactive rows.
- **Urgency:** an overdue date turns orange at 600 weight. Nothing else changes colour.
- **Legend:** on Today a drawn key at caption size sits under the log.

### Log heading
A section heading (Title) on the left and a muted tabular count on the right, with 8px of padding above a 1px ink rule. The ink rule closes the heading. Hairlines then separate the rows under it.

### Inline figures
Headline numbers are set inline as text, never as tiles: each value at Title size and 700 weight, followed by a muted label, with the line held between hairlines. Alert figures turn orange.

### Notice
A toast-in-place under the masthead. It has a marker-soft fill, marker-ink text at 600 weight and 6px radius, with a 28px dismiss button.

### Dialog
A native dialog, 460px wide (capped at the viewport minus 32px), with 10px radius, a hairline border and the pop shadow. It sits over the scrim and rises 6px over .2s when it opens. The header is sticky with a hairline below it. The body has 16px by 24px padding and a 16px gap.

### Inline panels
Forms that open within a page (payment plan entry, dialog sub-panels, banners) sit on a rail-tinted inset with r or r-lg corners and no border or shadow.

## Do's and Don'ts

### Do:
- **Do** open every request, meeting, payment and client row with a signifier from the shared helper, drawn at 18 to 20px with a 2.25 stroke.
- **Do** separate log rows with a 1px dashed strong hairline, and close every section heading with a 1px ink rule and a muted count.
- **Do** keep orange for overdue items, errors and destructive actions, and green for ownership, selection, focus and on-track progress.
- **Do** make the primary action ink and row actions outline, with at most one action per row.
- **Do** set dates, times, amounts and counts in tabular figures, right-aligned in rows.
- **Do** use the 2px marker outline (offset 2px) for focus everywhere.
- **Do** frame calendar and Gantt grids with a hairline and 10px corners. These are data tables, not cards.

### Don't:
- **Don't** build stat cards, KPI tiles or a big-number hero. Use an inline figures line.
- **Don't** put coloured status pills on rows. The signifier and the words carry the status.
- **Don't** fill buttons with green, or use orange for anything that isn't a problem.
- **Don't** shadow anything that sits on the sheet. Shadow is for the menu and dialogs.
- **Don't** add a second typeface or sizes outside the six steps.
- **Don't** set faint text on rail or hover fills (about 4.2:1). Use muted there.
