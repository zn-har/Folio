<script setup>
defineProps({title:String,subtitle:String,status:String,icon:{type:String,default:'file'},urgent:Boolean})
</script><template><button class="row" type="button"><DeskIcon :name="icon"/><span class="rowtext"><strong>{{title}}</strong><small>{{subtitle}}</small></span><span :class="['status',{urgent}]">{{status}}</span></button></template>
