<template>
  <el-dialog
    v-model="visible"
    :title="t('drafts.title')"
    width="min(780px, 92vw)"
    top="10vh"
    append-to-body
    @closed="emit('close')"
  >
    <div class="drafts">
      <p>{{ t('drafts.hint') }}</p>
      <div class="draft-controls">
        <input
          v-model="query"
          type="search"
          :placeholder="t('drafts.search')"
          :aria-label="t('drafts.search')"
          :disabled="busy"
        >
        <button
          type="button"
          :disabled="busy || loading"
          @click="refresh"
        >
          {{ t('drafts.refresh') }}
        </button>
      </div>
      <p v-if="loading">
        {{ t('drafts.loading') }}
      </p>
      <div
        v-else-if="active"
        class="draft-workspace"
      >
        <div class="draft-list">
          <button
            v-for="item of filtered"
            :key="item.key.windowId + item.key.documentId"
            type="button"
            :disabled="busy"
            :aria-pressed="active === item"
            @click="selection = item"
          >
            <strong>{{ item.title }}</strong>
            <time>{{ new Date(item.updatedAtMs).toLocaleString() }}</time>
            <span v-if="item.path">{{ item.path }}</span>
          </button>
        </div>
        <pre
          v-if="preview !== null"
          tabindex="0"
        >{{ preview }}</pre>
        <span v-else-if="!error">{{ t('drafts.loading') }}</span>
      </div>
      <p v-else-if="!error">
        {{ drafts.length ? t('drafts.noMatches') : t('drafts.empty') }}
      </p>
      <p
        v-if="error"
        role="alert"
      >
        {{ error }}
      </p>
      <p
        v-if="saved"
        role="status"
      >
        {{ t('drafts.saved', { path: saved }) }}
      </p>
      <div class="draft-controls actions">
        <button
          type="button"
          @click="visible = false"
        >
          {{ t('drafts.close') }}
        </button>
        <button
          type="button"
          data-action="save"
          :disabled="!ready"
          @click="recover('save')"
        >
          {{ t('drafts.save') }}
        </button>
        <button
          type="button"
          data-action="open"
          :disabled="!ready"
          @click="recover('open')"
        >
          {{ t('drafts.open') }}
        </button>
      </div>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { invokeChannel } from '@/platform'
import type { DraftSummary } from '@shared/types/ipc'

const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const visible = ref(true)
const query = ref('')
const drafts = ref<DraftSummary[]>([])
const selection = ref<DraftSummary>()
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const saved = ref('')
const preview = ref<string | null>(null)
const filtered = computed(() => {
  const term = query.value.trim().toLowerCase()
  return drafts.value.filter((item) =>
    [item.title, item.path].some((s) => s?.toLowerCase().includes(term))
  )
})
const active = computed(() => {
  const selected = selection.value
  return selected && filtered.value.includes(selected) ? selected : filtered.value[0]
})
const ready = computed(
  () => !busy.value && !loading.value && !!active.value && preview.value !== null
)
const report = (reason: unknown) => {
  error.value = t('drafts.error', { message: String(reason) })
}

async function refresh() {
  loading.value = true
  error.value = ''
  saved.value = ''
  selection.value = undefined
  drafts.value = []
  try {
    drafts.value = await invokeChannel('mt::drafts::list')
  } catch (reason) {
    report(reason)
  } finally {
    loading.value = false
  }
}

watch(active, async (item, _, onCleanup) => {
  let stale = false
  onCleanup(() => {
    stale = true
  })
  preview.value = null
  error.value = ''
  saved.value = ''
  if (!item) return
  try {
    const body = await invokeChannel('mt::drafts::preview', item.key)
    if (!stale) preview.value = body
  } catch (reason) {
    if (!stale) report(reason)
  }
})

async function recover(action: 'save' | 'open') {
  const item = active.value
  if (!ready.value || !item) return
  busy.value = true
  saved.value = ''
  error.value = ''
  try {
    if (action === 'save') {
      saved.value = (await invokeChannel('mt::drafts::save-copy', item.key)) ?? ''
    } else {
      await invokeChannel('mt::drafts::open-copy', item.key)
      visible.value = false
    }
  } catch (reason) {
    report(reason)
  } finally {
    busy.value = false
  }
}

onMounted(refresh)
</script>

<style scoped>
.drafts {
  display: grid;
  gap: 14px;
  color: var(--floatFontColor);
  overflow-wrap: anywhere;
}
.drafts p {
  margin: 0;
}
.draft-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.actions {
  justify-content: flex-end;
}
.drafts input,
.drafts button {
  color: inherit;
  padding: 8px 12px;
  border: 1px solid var(--floatBorderColor, #8885);
  border-radius: 6px;
  background: var(--inputBgColor);
}
.drafts input {
  flex: 1;
  min-width: 0;
}
.drafts button {
  cursor: pointer;
}
.drafts button:disabled {
  opacity: 0.5;
  cursor: default;
}
.drafts button:not(:disabled):hover,
.drafts button[aria-pressed='true'] {
  border-color: var(--themeColor);
}
.drafts button[data-action='open'] {
  background: var(--themeColor);
  color: white;
}
.draft-workspace {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  height: min(42vh, 380px);
  gap: 14px;
}
.draft-list,
.draft-workspace pre {
  overflow: auto;
}
.draft-list button {
  display: grid;
  gap: 4px;
  text-align: left;
  width: 100%;
  margin-bottom: 6px;
}
.draft-list span,
time {
  font-size: 12px;
  opacity: 0.8;
}
.draft-workspace pre {
  margin: 0;
  padding: 12px;
  white-space: pre-wrap;
  user-select: text;
  background: var(--inputBgColor);
}
</style>
