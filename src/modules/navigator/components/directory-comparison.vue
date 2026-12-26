<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { resolveDirectoryContents } from '@/utils/virtual-locations';
import { isVirtualDirectoryPath } from '@/utils/virtual-path-constants';
import { compareDirectories, type ComparisonRow, type Difference } from '@/modules/navigator/utils/compare-directories';

const props = defineProps<{
  leftPath: string;
  rightPath: string;
}>();
const { locale } = useI18n();
const chinese = computed(() => locale.value.startsWith('zh') || locale.value === 'ch');

function tr(zh: string, en: string) {
  return chinese.value ? zh : en;
}

const open = defineModel<boolean>('open', { default: false });
const busy = ref(false);
const rows = ref<ComparisonRow[] | null>(null);
const error = ref('');
const filter = ref<'all' | Difference>('all');
const limit = ref(200);
const eligible = computed(() => !!props.leftPath && !!props.rightPath
  && !isVirtualDirectoryPath(props.leftPath) && !isVirtualDirectoryPath(props.rightPath));
let generation = 0;

watch(() => [props.leftPath, props.rightPath], () => {
  generation++;
  rows.value = null;
  error.value = '';
  busy.value = false;
});

async function compare() {
  if (!eligible.value || busy.value) return;
  const request = ++generation;
  busy.value = true;
  rows.value = null;
  error.value = '';
  limit.value = 200;

  try {
    const options = {
      includeShortcutTargets: false,
      includeHardLinkCounts: false,
      includeItemCounts: false,
    };
    const [left, right] = await Promise.all([
      resolveDirectoryContents(props.leftPath, options, 15000),
      resolveDirectoryContents(props.rightPath, options, 15000),
    ]);
    if (request !== generation) return;
    rows.value = compareDirectories(left.entries, right.entries);
  }
  catch (cause) {
    if (request === generation) error.value = String(cause);
  }
  finally {
    if (request === generation) busy.value = false;
  }
}

const statuses: Difference[] = ['left-only', 'right-only', 'metadata-different', 'metadata-same', 'not-verified'];
const labels = computed<Record<Difference, string>>(() => ({
  'left-only': tr('仅左侧', 'Left only'),
  'right-only': tr('仅右侧', 'Right only'),
  'metadata-different': tr('可能修改', 'Possibly changed'),
  'metadata-same': tr('元数据相同', 'Matching metadata'),
  'not-verified': tr('未验证', 'Unverified'),
}));
const counts = computed(() => {
  const countsByStatus = Object.fromEntries(statuses.map(status => [status, 0])) as Record<Difference, number>;
  for (const row of rows.value ?? []) countsByStatus[row.status]++;
  return countsByStatus;
});
const filteredRows = computed(() => (rows.value ?? []).filter(row => filter.value === 'all' || row.status === filter.value));
</script>

<template>
  <section
    v-if="open"
    class="directory-comparison"
  >
    <div class="directory-comparison__toolbar">
      <button
        class="directory-comparison__button"
        @click="open = false"
      >
        {{ tr('关闭对比', 'Close comparison') }}
      </button>
      <button
        v-if="open"
        class="directory-comparison__button"
        :disabled="!eligible || busy"
        @click="compare"
      >
        {{ busy ? tr('读取中…', 'Reading…') : tr('比较 / 刷新', 'Compare / refresh') }}
      </button>
    </div>
    <div
      v-if="open"
      class="directory-comparison__body"
    >
      <div :title="leftPath">
        {{ tr('左侧：', 'Left: ') }}{{ leftPath }}
      </div>
      <div :title="rightPath">
        {{ tr('右侧：', 'Right: ') }}{{ rightPath }}
      </div>
      <div class="directory-comparison__note">
        {{ tr('只比较两个当前目录中可读取的项目（精确名称、类型、大小、修改日期）。权限或读取失败可能导致条目缺失。不递归、不校验内容、不自动同步；结果为本次读取快照。', 'Snapshot of readable immediate entries by exact name, type, size and modification date. Inaccessible entries may be absent. No recursion, content verification or automatic synchronization.') }}
      </div>
      <div v-if="!eligible">
        {{ tr('请选择两个真实目录。', 'Choose two actual folders.') }}
      </div>
      <div
        v-if="error"
        role="alert"
      >
        {{ tr('读取失败：', 'Read failed: ') }}{{ error }}
      </div>
      <template v-if="rows">
        <div class="directory-comparison__toolbar">
          <button
            class="directory-comparison__button"
            :aria-pressed="filter === 'all'"
            @click="filter = 'all'; limit = 200"
          >
            {{ tr('全部', 'All') }} {{ rows.length }}
          </button>
          <button
            v-for="status in statuses"
            :key="status"
            class="directory-comparison__button"
            :aria-pressed="filter === status"
            @click="filter = status; limit = 200"
          >
            {{ labels[status] }} {{ counts[status] }}
          </button>
        </div>
        <div class="directory-comparison__results">
          <div class="directory-comparison__row">
            <strong>{{ tr('状态', 'Status') }}</strong>
            <strong>{{ tr('名称', 'Name') }}</strong>
            <strong>{{ tr('左侧大小', 'Left size') }}</strong>
            <strong>{{ tr('右侧大小', 'Right size') }}</strong>
          </div>
          <div
            v-for="row in filteredRows.slice(0, limit)"
            :key="row.name"
            class="directory-comparison__row"
            :data-status="row.status"
            :title="row.name"
          >
            <span>{{ labels[row.status] }}</span>
            <span>{{ row.name }}</span>
            <span>{{ row.left && row.left.is_file ? row.left.size + ' B' : '—' }}</span>
            <span>{{ row.right && row.right.is_file ? row.right.size + ' B' : '—' }}</span>
          </div>
          <button
            v-if="limit < filteredRows.length"
            class="directory-comparison__button"
            @click="limit += 200"
          >
            {{ tr('显示更多', 'Show more') }}
          </button>
          <div v-if="filteredRows.length === 0">
            {{ tr('没有匹配的项目', 'No matching entries') }}
          </div>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.directory-comparison {
  min-width: 0;
  border: 1px solid hsl(var(--border));
  border-radius: var(--radius-sm);
  background-color: hsl(var(--background));
  font-size: 0.75rem;
  margin-block: 4px;
}

.directory-comparison__toolbar {
  display: flex;
  flex-wrap: wrap;
  padding: 4px;
  gap: 4px;
}

.directory-comparison__button {
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  background-color: hsl(var(--muted));
}

.directory-comparison__button[aria-pressed="true"] {
  background-color: hsl(var(--accent));
  font-weight: 600;
}

.directory-comparison__button:disabled {
  opacity: 0.5;
}

.directory-comparison__body {
  max-width: 100%;
  padding: 6px;
  overflow-wrap: anywhere;
}

.directory-comparison__note {
  opacity: 0.8;
  padding-block: 4px;
}

.directory-comparison__results {
  overflow: auto;
  max-height: 180px;
}

.directory-comparison__row {
  display: grid;
  padding: 4px;
  border-top: 1px solid hsl(var(--border));
  font-size: 0.75rem;
  gap: 8px;
  grid-template-columns: minmax(85px, max-content) minmax(100px, 1fr) 95px 95px;
}

.directory-comparison__row[data-status="left-only"] {
  color: #bf8500;
}

.directory-comparison__row[data-status="right-only"] {
  color: #3888c8;
}

.directory-comparison__row[data-status="metadata-different"] {
  color: #b064b6;
}
</style>
