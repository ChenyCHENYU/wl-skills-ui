<template>
  <section data-testid="order-page" class="lifecycle-page">
    <button @click="detailVisible = true">查看详情</button>
    <div v-show="detailVisible" class="plan-dialog" data-testid="detail">
      <header>
        <span>订单详情</span>
        <input v-model="draft" aria-label="草稿" />
        <button @click="detailVisible = false">关闭详情</button>
        <button @click="emptyItems = !emptyItems">切换子项数据</button>
      </header>
      <div class="plan-dialog__body">
        <div class="edit-section">
          <div ref="splitRef" class="drager_row" data-testid="lifecycle-split">
            <div class="drager_top" :style="{ height: `${topHeight}px` }">
              <div class="anchor-content"><section v-for="item in 5" :key="item">{{ item }} 基本信息 / 收款信息 / 收货信息</section></div>
            </div>
            <div class="slider_row" data-testid="lifecycle-handle" @pointerdown="beginDrag" />
            <div class="drager_bottom" data-testid="lifecycle-bottom">
              <ElTabs v-model="activeTab" class="lifecycle-tabs">
                <ElTabPane label="子项信息" name="items"><LifecycleGrid :empty="emptyItems" /></ElTabPane>
                <ElTabPane label="收款协议" name="schedule"><LifecycleGrid :empty="true" /></ElTabPane>
                <ElTabPane label="收款执行明细" name="execution"><LifecycleGrid :empty="true" /></ElTabPane>
              </ElTabs>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
<script setup lang="ts">
import { ref, onBeforeUnmount } from "vue";
import LifecycleGrid from "./LifecycleGrid.vue";
const detailVisible = ref(false);
const activeTab = ref("items");
const emptyItems = ref(false);
const draft = ref("");
const topHeight = ref(240);
const splitRef = ref<HTMLElement>();
function move(event: PointerEvent) {
  const bounds = splitRef.value!.getBoundingClientRect();
  topHeight.value = Math.max(80, Math.min(bounds.height - 240, event.clientY - bounds.top));
}
function endDrag() {
  document.removeEventListener("pointermove", move);
  document.removeEventListener("pointerup", endDrag);
}
function beginDrag(event: PointerEvent) {
  event.preventDefault();
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", endDrag, { once: true });
}
onBeforeUnmount(endDrag);
</script>
<style scoped>
.lifecycle-page { position:relative; height:calc(100vh - 70px); overflow:hidden; }
.plan-dialog { position:absolute; inset:0; display:flex; flex-direction:column; overflow:hidden; background:white; }
header { flex:0 0 44px; display:flex; align-items:center; gap:12px; }
.plan-dialog__body { flex:1; min-height:0; overflow:auto; padding:8px 16px; }
.edit-section { height:100%; display:flex; flex-direction:column; min-height:0; }
.drager_row { display:flex; flex-direction:column; flex:1; min-height:0; overflow:hidden; }
.drager_top { flex-shrink:0; overflow:hidden; min-height:0; }
.anchor-content { height:100%; overflow:auto; }
.anchor-content > section { height:160px; }
.drager_bottom { display:flex; flex-direction:column; flex:1; min-height:0; overflow:hidden; }
.lifecycle-tabs { height:100%; flex:1; display:flex; flex-direction:column; min-height:0; }
.lifecycle-tabs :deep(.el-tabs__header) { flex-shrink:0; }
.lifecycle-tabs :deep(.el-tabs__content) { flex:1; min-height:0; overflow:hidden; }
.lifecycle-tabs :deep(.el-tab-pane) { height:100%; display:flex; flex-direction:column; min-height:0; }
</style>
