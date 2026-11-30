# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- **Primary: the freelancer (owner).** A solo freelancer running their own client work. They open the workspace every day on a laptop browser, and check it on a phone too, mainly the Today view on the go. Their job is to see what needs them today, chase what they are waiting on, keep deadlines and payments on track, and book meetings.
- **Secondary: clients.** Each client has a portal they open now and then to agree a due date, submit a deliverable link or upload a file (up to 5 MB), see requested changes, choose a meeting time and see their meetings. Clients never see money.

## Product Purpose
Folio is a client workspace for one freelancer. It tracks what each side is waiting on, prompts follow-ups on time, keeps project fees and payment plans honest, and books meetings. Success is the owner opening Today and knowing at once what needs doing, with nothing slipping through.

## Positioning
A one-person CRM built around "who is waiting on whom". Every request has an owner (You or Client), a due date that can be agreed through the portal, and a follow-up date. The owner and the client share one source of truth without the client seeing private notes or money.

## Operating Context
- Owner surfaces: Today (needs you, today's meetings, this week, waiting on clients), Calendar (week and month planner of due and follow-up dates), Clients (list with search, sort and archive; detail with contact, private notes with version history, project terms, payment plan, portal invitations, request list or Gantt view, meetings, activity), Proposals (drafts and sent proposals or quotes, accepted, closed), Requests (open and completed), Meetings (upcoming, past and canceled).
- Creation goes through one "New…" menu (request, meeting, proposal or quote, client, payment) and modal dialogs.
- Proposals and quotes are shared as a public link (`/#proposal=<token>`). When the client accepts, Folio creates or updates the client, sets project terms, adds the payment plan and a task per deliverable, and hands the client straight into portal sign-up. A sent proposal is frozen: withdraw and duplicate to change it.
- Booking runs through the owner's Cal.com or Calendly link and webhooks.
- Reminder emails go out through Resend.
- The client portal lives at `/<client name>`. The owner can preview it read-only.

## Capabilities and Constraints
- Nuxt 4 SPA (`ssr: false`) with Nitro API routes and SQLite. The server is the source of truth, and the app reloads the workspace after each change.
- A strict CSP (`default-src 'self'`) blocks third-party fonts and scripts from CDNs, so fonts must be self-hosted or system fonts.
- Money is stored in minor units, per client currency (default INR).
- Terms in use: request, follow-up, submission, agreed due date, waiting on, booking request, payment plan, advance, phase, archive.

## Brand Commitments
- The name "Folio" stays. Colour, type and the current green-dot wordmark are not binding.

## Evidence on Hand
- No real customer data, testimonials or marketing claims. None should be invented.

## Product Principles
1. Today first: the most important view answers "what needs me now?" in one glance, on laptop and phone alike.
2. Always show who holds the ball: every request shows whether it is waiting on you or on the client.
3. Calm, not alarming: overdue items stand out clearly, but the workspace never shouts.
4. Clients get a simple, trustworthy portal, never a cut-down admin screen.
5. Nothing hidden: archive instead of delete where possible, and keep history visible.

## Accessibility & Inclusion
- Keep the keyboard support already in place: native dialogs, focus return, aria-pressed toggles and aria-current. Visible focus is required. Aim for WCAG 2.2 AA contrast.
