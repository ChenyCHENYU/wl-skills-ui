<template>
  <div class="ag-grid-table">
    <div class="ag-root-wrapper">
      <div class="ag-header">编号 / 名称</div>
      <div class="ag-body-viewport">
        <div v-if="!empty" class="rows"><div v-for="row in 30" :key="row">记录 {{ row }}</div></div>
      </div>
      <div class="ag-overlay" :class="{ 'ag-hidden': !empty }">
        <div class="ag-overlay-no-rows-wrapper"><span class="ag-overlay-no-rows-center">暂无数据</span></div>
      </div>
    </div>
  </div>
</template>
<script setup lang="ts">
defineProps<{ empty: boolean }>();
</script>
<style scoped>
.ag-grid-table,.ag-root-wrapper { display:flex; flex-direction:column; flex:1; height:100%; min-height:0; position:relative; }
.ag-header { flex:0 0 36px; height:36px; }
.ag-body-viewport { flex:1; min-height:0; overflow:auto; }
.rows > div { height:26px; }
.ag-overlay { position:absolute; inset:0; pointer-events:none; }
.ag-hidden { display:none; }
</style>
