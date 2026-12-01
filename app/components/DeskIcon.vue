<script setup>
// One stroke family for navigation icons and rapid-log signifiers.
defineProps({ name: String, size: { type: [Number, String], default: 22 } })
const paths = {
  Calendar: 'M4 6.5h16V20H4z M8 3.5v4m8-4v4M4 10.5h16 M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01',
  Today: 'M4 6.5h16V20H4z M8 3.5v4m8-4v4M4 10.5h16 M9 15l2 2 4-4',
  Clients: 'M3.5 19.5v-1.5a4.5 4.5 0 0 1 9 0v1.5 M8 11a3.25 3.25 0 1 0 0-6.5A3.25 3.25 0 0 0 8 11Z M15.5 19.5v-1.5a4.5 4.5 0 0 0-2-3.7 M14.5 4.6a3.25 3.25 0 0 1 0 6.3 M20.5 19.5v-1.5a4.5 4.5 0 0 0-3-4.25',
  Requests: 'M4 13.5 6.5 5h11l2.5 8.5V19H4z M4 13.5h4.5l1.5 2.5h4l1.5-2.5H20',
  Meetings: 'M12 4.5a7.5 7.5 0 1 1 0 15 7.5 7.5 0 0 1 0-15Z M12 8v4.25l2.75 1.75',
  Proposals: 'M6.5 3.5h8l3 3v14h-11z M9.5 10.5h5 M9.5 14h5 M9.5 17.5h3',
  Payments: 'M3.5 6.5h17v11h-17z M12 9.75a2.25 2.25 0 1 1 0 4.5 2.25 2.25 0 0 1 0-4.5Z M6.5 12h.01 M17.5 12h.01',
  more: 'M6 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z M12 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z M18 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3Z',
  profile:'M12 12a3.75 3.75 0 1 0 0-7.5 3.75 3.75 0 0 0 0 7.5Z M5 19.5a7 7 0 0 1 14 0',
  copy: 'M9 9h10.5v10.5H9z M15 9V4.5H4.5V15H9',
  settings: 'M4 7h9m4 0h3M4 17h3m4 0h9 M15 5v4 M9 15v4',
  logout: 'M14 4.5H6.5v15H14 M10.5 12H20m-3-3 3 3-3 3',
  plus: 'M12 5v14M5 12h14',
  close: 'M6.5 6.5l11 11m0-11-11 11',
  back: 'M14.5 6 8.5 12l6 6',
  search: 'M10.5 4.5a6 6 0 1 1 0 12 6 6 0 0 1 0-12Z M15 15l4.5 4.5',
  file: 'M7 3.5h7l4 4v13H7z M14 3.5v4h4',
  link: 'M10 14a4 4 0 0 0 5.66 0l2.83-2.83a4 4 0 0 0-5.66-5.66L11.5 6.8 M14 10a4 4 0 0 0-5.66 0L5.5 12.83a4 4 0 0 0 5.66 5.66l1.33-1.3',
  // Rapid-log signifiers
  task: 'M12 6.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Z',
  waiting: 'M7 12h10',
  follow: 'M9.5 6.5 15 12l-5.5 5.5',
  event: 'M12 6.75a5.25 5.25 0 1 1 0 10.5 5.25 5.25 0 0 1 0-10.5Z',
  submission: 'M12 4.5v9.5 M8 10l4 4 4-4 M5.5 19h13',
  payment: 'M4 7.5h16v9H4z M12 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z',
  done: 'M7.5 7.5l9 9m0-9-9 9',
}
const filled = new Set(['task', 'more'])
const sigs = new Set(['waiting', 'follow', 'event', 'submission', 'payment', 'done'])
</script>

<template>
  <svg aria-hidden="true" :width="size" :height="size" viewBox="0 0 24 24" :fill="filled.has(name) ? 'currentColor' : 'none'"
    stroke="currentColor" :stroke-width="filled.has(name) ? 0 : sigs.has(name) ? 2.25 : 1.75" stroke-linecap="round" stroke-linejoin="round"><path :d="paths[name]" /></svg>
</template>
