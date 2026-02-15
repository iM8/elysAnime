<script setup>
import CoverImage from './CoverImage.vue'

defineProps({
    items: { type: Array, default: () => [] }
})

const emit = defineEmits(['select'])

function statusText(remarks) {
    if (!remarks) return ''
    if (/完结|完/.test(remarks)) return '完结'
    return '连载'
}
function statusClass(remarks) {
    if (/完结|完/.test(remarks)) return 'bg-[var(--af-danger-soft)] text-[var(--af-danger)]'
    return 'bg-[var(--af-brand-soft)] text-[var(--af-brand)]'
}
</script>

<template>
    <div class="card-base">
        <div class="flex items-center justify-between p-3.5 border-b border-[var(--af-border-soft-20)] text-16px font-700">
            热门日漫排行榜
            <span class="text-12px font-400 text-[var(--af-text-sub)]">更多</span>
        </div>
        <div v-for="item in items.slice(0, 5)" :key="item.id"
            class="flex gap-2.5 p-3.5 border-b border-[var(--af-border-soft-20)] cursor-pointer transition last:border-b-none hover:bg-[var(--af-bg-layer-2)]"
            @click="emit('select', item)">
            <CoverImage
                :src="item.cover"
                :alt="item.title"
                wrapper-class="w-70px h-95px rounded shrink-0 bg-[var(--af-bg-elevated)]"
                img-class="w-full h-full object-cover block"
            />
            <div class="flex-1 min-w-0">
                <div class="text-14px font-600 mb-1 overflow-hidden text-ellipsis whitespace-nowrap">{{ item.title }}
                </div>
                <div class="text-12px text-[var(--af-text-sub)] leading-relax">
                    <div>状态：<span class="text-11px px-1.5 py-0.5 rounded-sm font-600"
                            :class="statusClass(item.remarks)">{{ statusText(item.remarks) || item.remarks }}</span>
                    </div>
                    <div v-if="item.typeName">类型：{{ item.typeName }}</div>
                </div>
            </div>
        </div>
        <div v-if="!items.length" class="p-5 text-center text-[var(--af-text-dim)] text-13px">
            暂无数据
        </div>
    </div>
</template>
