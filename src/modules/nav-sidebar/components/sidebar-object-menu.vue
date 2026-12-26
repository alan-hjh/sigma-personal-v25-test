<!-- SPDX-License-Identifier: GPL-3.0-or-later -->
<script setup lang="ts">
import { computed } from 'vue';
import {
  FolderOpenIcon, SquarePlusIcon, CopyIcon, PinIcon, PinOffIcon, ArrowUpIcon, ArrowDownIcon, InfoIcon,
} from '@lucide/vue';
import { useI18n } from 'vue-i18n';
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/components/ui/context-menu';

const props = defineProps<{
  kind: 'pinned' | 'drive' | 'remote' | 'tag' | 'locations';
  canPin?: boolean;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  canProperties?: boolean;
}>();
const emit = defineEmits<{
  open: [];
  newTab: [];
  copy: [];
  pin: [];
  unpin: [];
  move: [delta: number];
  properties: [];
}>();
const { locale } = useI18n();
const zh = computed(() => locale.value === 'ch' || locale.value.startsWith('zh'));

function label(en: string, chinese: string) {
  return zh.value ? chinese : en;
}
</script>

<template>
  <ContextMenu>
    <ContextMenuTrigger as-child>
      <slot />
    </ContextMenuTrigger>
    <ContextMenuContent
      class="personal-compact-context-menu"
      :data-e2e-context-kind="`sidebar-${kind}`"
    >
      <ContextMenuItem
        data-e2e-context-action="open"
        @select="emit('open')"
      >
        <FolderOpenIcon :size="16" />
        {{ kind === 'tag' ? label('View tagged items', '查看标签项目') : label('Open', '打开') }}
      </ContextMenuItem>
      <ContextMenuItem
        v-if="kind !== 'tag'"
        data-e2e-context-action="newTab"
        @select="emit('newTab')"
      >
        <SquarePlusIcon :size="16" />
        {{ label('Open in new tab', '在新标签页打开') }}
      </ContextMenuItem>
      <ContextMenuItem
        v-if="kind !== 'locations'"
        data-e2e-context-action="copy"
        @select="emit('copy')"
      >
        <CopyIcon :size="16" />
        {{ kind === 'tag' ? label('Copy tag name', '复制标签名称') : label('Copy path', '复制路径') }}
      </ContextMenuItem>
      <template v-if="kind === 'pinned'">
        <ContextMenuSeparator />
        <ContextMenuItem
          :disabled="!props.canMoveUp"
          @select="emit('move', -1)"
        >
          <ArrowUpIcon :size="16" />
          {{ label('Move up', '上移固定项') }}
        </ContextMenuItem>
        <ContextMenuItem
          :disabled="!props.canMoveDown"
          @select="emit('move', 1)"
        >
          <ArrowDownIcon :size="16" />
          {{ label('Move down', '下移固定项') }}
        </ContextMenuItem>
        <ContextMenuItem
          data-e2e-context-action="unpin"
          @select="emit('unpin')"
        >
          <PinOffIcon :size="16" />
          {{ label('Unpin (keep original)', '取消固定（保留原文件）') }}
        </ContextMenuItem>
      </template>
      <ContextMenuItem
        v-if="canPin && kind !== 'pinned'"
        data-e2e-context-action="pin"
        @select="emit('pin')"
      >
        <PinIcon :size="16" />
        {{ label('Pin to sidebar', '固定到侧栏') }}
      </ContextMenuItem>
      <ContextMenuItem
        v-if="canProperties"
        data-e2e-context-action="properties"
        @select="emit('properties')"
      >
        <InfoIcon :size="16" />
        {{ label('Properties', '属性') }}
      </ContextMenuItem>
    </ContextMenuContent>
  </ContextMenu>
</template>
