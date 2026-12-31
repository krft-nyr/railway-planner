<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from "vue";

defineProps<{
  names: string[];
}>();

const emit = defineEmits<{
  confirm: [name: string | undefined];
  cancel: [];
}>();

const dialog = ref<HTMLDialogElement | null>(null);
const selectedName = ref<string | null>(null);

function confirmMerge(): void {
  if (selectedName.value !== null) {
    emit("confirm", selectedName.value);
  }
}

onMounted(() => {
  dialog.value?.showModal();
});

onBeforeUnmount(() => {
  dialog.value?.close();
});
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="station-merge-dialog"
      aria-labelledby="station-merge-title"
      @cancel.prevent="emit('cancel')"
    >
      <form @submit.prevent="confirmMerge">
        <h2 id="station-merge-title">複数の駅名があります</h2>
        <p class="station-merge-description">
          統合後の駅名を選択してください。
        </p>
        <div class="station-merge-names">
          <label
            v-for="name in names"
            :key="name"
            class="station-merge-name"
            :class="{ 'station-merge-name--selected': selectedName === name }"
          >
            <input v-model="selectedName" type="radio" :value="name" name="station-merge-name" />
            <span>{{ name }}</span>
          </label>
        </div>
        <div class="station-merge-actions">
          <button
            type="submit"
            class="station-merge-confirm"
            :disabled="selectedName === null"
          >
            選択した駅名で統合
          </button>
          <button
            type="button"
            class="station-route-button station-route-button--neutral"
            @click="emit('confirm', undefined)"
          >
            統一しない
          </button>
          <button
            type="button"
            class="station-route-button station-route-button--neutral"
            @click="emit('cancel')"
          >
            キャンセル
          </button>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
.station-merge-dialog {
  width: 380px;
  max-width: calc(100vw - 32px);
  max-height: calc(100vh - 48px);
  margin: auto;
  padding: 24px;
  overflow-y: auto;
  background: #ffffff;
  color: #1e293b;
  border: 1px solid #dbe2ea;
  border-radius: 8px;
  box-shadow: 0 8px 32px #0f172a33;
}

.station-merge-dialog::backdrop {
  background: #0f172a66;
}

.station-merge-dialog h2 {
  margin: 0 0 8px;
  font-size: 18px;
}

.station-merge-description {
  margin: 0 0 16px;
  color: #64748b;
  font-size: 13px;
}

.station-merge-names {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 240px;
  overflow-y: auto;
}

.station-merge-name {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px;
  font-size: 14px;
  border: 1px solid #cbd5e1;
  border-radius: 5px;
  cursor: pointer;
}

.station-merge-name:hover {
  background: #f8fafc;
}

.station-merge-name--selected {
  background: #eff6ff;
  border-color: #2563eb;
}

.station-merge-name span {
  overflow-wrap: anywhere;
}

.station-merge-name input {
  flex-shrink: 0;
  accent-color: #2563eb;
}

.station-merge-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 20px;
}

.station-merge-confirm {
  width: 100%;
  padding: 10px 12px;
  color: #ffffff;
  background: #2563eb;
  border: 1px solid #2563eb;
  border-radius: 5px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.station-merge-confirm:disabled {
  opacity: 0.4;
  cursor: default;
}
</style>