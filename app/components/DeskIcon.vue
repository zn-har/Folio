<script setup>
defineProps({name:String})
const paths={Today:'M3 9h18 M6 3v4m12-4v4 M5 5h14a2 2 0 0 1 2 2v13H3V7a2 2 0 0 1 2-2Z',Clients:'M3 20v-2a5 5 0 0 1 10 0v2m3-7a5 5 0 0 1 5 5v2 M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm3-4a4 4 0 0 1 0 8',Requests:'M3 13l3-9h12l3 9v6H3Zm0 0h5l2 3h4l2-3h5',Meetings:'M3 8h18 M6 3v4m12-4v4 M4 5h16v15H4Z',file:'M6 2h8l5 5v15H6Zm8 0v6h5',task:'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',settings:'M3 7h9m4 0h5M3 17h3m4 0h11 M16 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM10 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z'}
</script><template><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"><path :d="paths[name]"/></svg></template>
