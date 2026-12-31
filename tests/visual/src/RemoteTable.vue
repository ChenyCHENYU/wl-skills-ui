<script setup lang="ts">
import { ref } from "vue";
import { MachTable } from "@agile-team/mach-table-vue";
import { useMachTableQuery } from "@agile-team/mach-table-vue/workflows";
import "@agile-team/mach-table-vue/styles.css";

const pages = ref<number[]>([]);
const rows = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, name: "订单 " + (i + 1) }));
const orders = useMachTableQuery({
  query: {}, rowKey: "id", pageSize: 6, pageSizeOptions: [6, 12], keepPreviousData: true,
  request: async ({ page, pageSize }) => {
    pages.value.push(page);
    if (page === 2 && pages.value.length === 2) throw new Error("模拟查询中断");
    return { rows: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length };
  },
  errorOverlay: () => "查询中断",
});
</script>

<template>
  <output data-testid="pages">{{ pages.join(",") }}</output>
  <button v-if="orders.error.value" :disabled="orders.loading.value" @click="orders.retry()">重试订单</button>
  <div style="height: 420px">
    <MachTable v-bind="orders.bindings.value" :column-defs="[{ field: 'name', headerName: '名称' }]" />
  </div>
</template>
