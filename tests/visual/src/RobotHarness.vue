<script setup lang="ts">
import { ref } from "vue";
import { NButton, NCard, NConfigProvider, NGrid, NGridItem, NModal, NMessageProvider, darkTheme } from "naive-ui";
import { C_Form } from "@robot-admin/naive-ui-components/C_Form";
import { C_Table } from "@robot-admin/naive-ui-components/C_Table";

const dark = ref(false);
const show = ref(false);
const form = ref<{ isSubmitting: boolean }>();
const draft = ref({ name: "" });
const rows = ref([{ id: 1, name: "测试订单" }]);
const attempts = ref(0);
const failed = ref(false);
const options = [{ prop: "name", type: "input", label: "名称", placeholder: "输入名称",
  rules: [{ required: true, message: "请输入订单名称", trigger: ["blur", "input"] }] }];
const config = {
  labelPlacement: "left",
  labelWidth: 64,
  async onSubmit({ model }: { model: { name: string } }) {
    attempts.value++;
    await new Promise<void>(resolve => window.addEventListener("finish-save", () => resolve(), { once: true }));
    if (attempts.value === 1) {
      failed.value = true;
      throw new Error("模拟保存失败");
    }
    rows.value = [{ id: 1, name: model.name }];
    failed.value = false;
    show.value = false;
  },
};
</script>

<template>
  <NConfigProvider :theme="dark ? darkTheme : null">
    <NMessageProvider>
      <NCard data-testid="workspace" title="订单">
        <NGrid cols="1 600:2" :y-gap="8">
          <NGridItem><NButton @click="dark = !dark">切换主题</NButton></NGridItem>
          <NGridItem><NButton @click="show = true">编辑订单</NButton></NGridItem>
        </NGrid>
        <C_Table :columns="[{ title: '名称', key: 'name' }]" :data="rows"
          :config="{ toolbar: { show: false }, pagination: false }" />
      </NCard>
      <output hidden data-testid="attempts">{{ attempts }}</output>
      <NModal v-model:show="show" :closable="!form?.isSubmitting" :close-on-esc="!form?.isSubmitting" preset="card" title="编辑订单" style="width: min(460px, 94vw)" :mask-closable="false">
        <C_Form ref="form" v-model="draft" :options="options" :config="config">
          <template #action="{ submit, submitting }">
            <NButton :disabled="submitting" @click="show = false">取消编辑</NButton>
            <NButton :loading="submitting" :disabled="submitting" @click="submit">确认修改</NButton>
          </template>
        </C_Form>
        <p v-if="failed" role="alert">未保存，请重试</p>
      </NModal>
    </NMessageProvider>
  </NConfigProvider>
</template>
