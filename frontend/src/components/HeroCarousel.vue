<script setup>
import { computed, ref, onBeforeUnmount, watch } from 'vue'
import { formatEpisodeInfo, inferEpisodeStatus } from '../common/episodeInfo'
import CoverImage from './CoverImage.vue'

const props = defineProps({
    items: { type: Array, default: () => [] }
})

const emit = defineEmits(['select'])

const current = ref(0)
const trackIndex = ref(0)
const transitionEnabled = ref(true)
const isHovering = ref(false)
let timer = null
let reenableRaf = null
const AUTO_DELAY_MS = 4500

const trackItems = computed(() => {
    if (props.items.length <= 1) return props.items
    const first = props.items[0]
    const last = props.items[props.items.length - 1]
    return [last, ...props.items, first]
})

function startAuto() {
    stopAuto()
    if (props.items.length <= 1 || isHovering.value) return
    timer = setTimeout(() => {
        timer = null
        goNext()
    }, AUTO_DELAY_MS)
}

function stopAuto() {
    if (timer) {
        clearTimeout(timer)
        timer = null
    }
}

function toTrackIndex(logicalIndex) {
    if (props.items.length <= 1) return logicalIndex
    return logicalIndex + 1
}

function jumpWithoutTransition(targetTrackIndex) {
    transitionEnabled.value = false
    trackIndex.value = targetTrackIndex

    if (typeof window !== 'undefined') {
        if (reenableRaf) cancelAnimationFrame(reenableRaf)
        reenableRaf = requestAnimationFrame(() => {
            reenableRaf = requestAnimationFrame(() => {
                transitionEnabled.value = true
                reenableRaf = null
            })
        })
    } else {
        transitionEnabled.value = true
    }
}

function slideToLogical(targetLogicalIndex) {
    if (props.items.length <= 1) {
        current.value = 0
        trackIndex.value = 0
        return
    }

    current.value = targetLogicalIndex
    transitionEnabled.value = true
    trackIndex.value = toTrackIndex(targetLogicalIndex)
}

function goNext() {
    const len = props.items.length
    if (len <= 1) return

    transitionEnabled.value = true
    if (current.value === len - 1) {
        current.value = 0
        trackIndex.value = len + 1 // Clone of the first slide
        return
    }

    current.value += 1
    trackIndex.value += 1
}

function handleTrackTransitionEnd(event) {
    if (event.target !== event.currentTarget) return
    const len = props.items.length
    if (len <= 1) return

    if (trackIndex.value === len + 1) {
        jumpWithoutTransition(1)
    } else if (trackIndex.value === 0) {
        jumpWithoutTransition(len)
    }

    if (!isHovering.value) startAuto()
}

function goTo(index) {
    if (index === current.value) {
        if (!isHovering.value) startAuto()
        return
    }

    slideToLogical(index)
    stopAuto()
}

function handleMouseEnter() {
    isHovering.value = true
    stopAuto()
}

function handleMouseLeave() {
    isHovering.value = false
    startAuto()
}

function episodeText(item) {
    return formatEpisodeInfo(item)
}

function statusClass(item) {
    const status = inferEpisodeStatus(item)
    if (status === 'finished') {
        return 'bg-[var(--af-hero-status-done-bg)] text-[var(--af-hero-status-done-text)] border-[var(--af-hero-status-done-border)]'
    }
    if (status === 'airing') {
        return 'bg-[var(--af-hero-status-airing-bg)] text-[var(--af-hero-status-airing-text)] border-[var(--af-hero-status-airing-border)]'
    }
    return 'bg-[var(--af-hero-status-upcoming-bg)] text-[var(--af-hero-status-upcoming-text)] border-[var(--af-hero-status-upcoming-border)]'
}

function tagsOf(item) {
    if (Array.isArray(item?.genres) && item.genres.length) {
        return item.genres.slice(0, 3)
    }

    if (item?.typeName) {
        const tags = String(item.typeName)
            .split(/[\/|,，\s]+/)
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 3)
        if (tags.length) return tags
    }

    const fallback = [item?.area, item?.year].filter(Boolean).slice(0, 3)
    return fallback.length ? fallback : ['Anime']
}

function isCoverEager(index) {
    if (props.items.length <= 1) return true
    const len = props.items.length
    const nextIndex = (current.value + 1) % len
    const prevIndex = (current.value - 1 + len) % len
    return index === current.value || index === nextIndex || index === prevIndex
}

watch(
    () => props.items.length,
    (len) => {
        stopAuto()

        if (len <= 0) {
            current.value = 0
            trackIndex.value = 0
            transitionEnabled.value = true
            return
        }

        if (current.value >= len) current.value = 0

        if (len === 1) {
            trackIndex.value = 0
            transitionEnabled.value = true
            return
        }

        jumpWithoutTransition(toTrackIndex(current.value))
        startAuto()
    },
    { immediate: true }
)

onBeforeUnmount(() => {
    stopAuto()
    if (reenableRaf) cancelAnimationFrame(reenableRaf)
})
</script>

<template>
    <section v-if="items.length"
        class="relative my-4 rounded-[22px] overflow-hidden border border-[var(--af-card-border)]"
        @mouseenter="handleMouseEnter" @mouseleave="handleMouseLeave">
        <div
            class="flex h-[300px] md:h-[420px] ease-out"
            :class="transitionEnabled ? 'transition-transform duration-700' : 'transition-none'"
            :style="{ transform: `translateX(-${trackIndex * 100}%)` }"
            @transitionend="handleTrackTransitionEnd">
            <article v-for="(item, i) in trackItems" :key="`${item.id || item.title || 'hero'}-${i}`"
                :class="[
                    'relative min-w-full h-full cursor-pointer overflow-hidden hero-slide',
                    i === trackIndex ? 'hero-slide-active' : 'hero-slide-inactive'
                ]"
                @click="emit('select', item)">
                <img
                    :src="item.cover"
                    :alt="item.title"
                    class="hero-bg-cover absolute right-0 top-0 w-50p h-full object-cover blur-[2px] block"
                />

                <div
                    class="absolute inset-0 bg-hero-swiper-mask">
                </div>

                <div class="absolute inset-0 z-2 flex items-end">
                    <div class="w-full px-5 md:px-8 pb-5 md:pb-7">
                        <div class="flex items-end gap-5 md:gap-7 max-w-full md:max-w-[78%]">
                            <div
                                class="hero-anim-item w-[118px] h-[168px] md:w-[220px] md:h-[312px] rounded-[12px] md:rounded-[14px] overflow-hidden border border-[var(--af-hero-poster-border)] shadow-[var(--af-hero-poster-shadow)] shrink-0"
                                data-anim="poster">
                                <CoverImage
                                    :src="item.cover"
                                    :alt="item.title"
                                    :eager="isCoverEager((i - 1 + items.length) % items.length)"
                                    wrapper-class="w-full h-full"
                                    img-class="w-full h-full object-cover block"
                                />
                            </div>

                            <div class="min-w-0 pb-1">
                                <span
                                    class="hero-anim-item inline-flex items-center rounded-[8px] border px-3 py-1 text-[14px] md:text-[18px] font-600"
                                    data-anim="badge"
                                    :class="statusClass(item)">
                                    {{ episodeText(item) }}
                                </span>

                                <h2
                                    class="hero-anim-item mt-2.5 text-[var(--af-header-text)] text-[32px] md:text-[52px] leading-[1.05] font-700 m-0 line-clamp-2"
                                    data-anim="title">
                                    {{ item.title }}
                                </h2>

                                <p
                                    class="hero-anim-item m-0 mt-1 text-[var(--af-text-gold)] text-[16px] md:text-[30px] leading-[1.2] line-clamp-1"
                                    data-anim="subtitle">
                                    {{ item.originalTitle || item.remarks || item.typeName || 'Anime' }}
                                </p>

                                <div class="hero-anim-item mt-3 flex flex-wrap gap-2" data-anim="tags">
                                    <span v-for="tag in tagsOf(item)" :key="tag"
                                        class="inline-flex items-center rounded-[7px] bg-[var(--af-hero-tag-bg)] text-[var(--af-hero-tag-text)] text-[12px] md:text-[16px] px-2.5 py-1">
                                        {{ tag }}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </article>
        </div>

        <div v-if="items.length > 1" class="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 z-5">
            <button v-for="(_, i) in items" :key="i" class="h-2 rounded-full border-none transition-all"
                :class="i === current ? 'w-5 bg-[var(--af-hero-dot-active)]' : 'w-2 bg-[var(--af-hero-dot-idle)] hover:bg-[var(--af-hero-dot-idle-hover)]'"
                @click="goTo(i)"></button>
        </div>
    </section>
</template>

<style scoped>
.hero-slide .hero-bg-cover {
    opacity: 0;
    transition: opacity 620ms cubic-bezier(0.22, 1, 0.36, 1);
    will-change: opacity;
}

.hero-slide-active .hero-bg-cover {
    opacity: 0.55;
    transition-delay: 120ms;
}

.hero-slide-inactive .hero-bg-cover {
    opacity: 0;
    transition-delay: 0ms;
}

.hero-slide .hero-anim-item {
    opacity: 0;
    transform: translate3d(28px, 0, 0) scale(0.985);
    filter: blur(2px);
    transition-property: opacity, transform, filter;
    transition-duration: 360ms;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    will-change: opacity, transform, filter;
}

.hero-slide-active .hero-anim-item {
    opacity: 1;
    transform: translate3d(0, 0, 0) scale(1);
    filter: blur(0);
    transition-duration: 760ms;
    transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
}

.hero-slide-active [data-anim='poster'] {
    transition-delay: 40ms;
}

.hero-slide-active [data-anim='badge'] {
    transition-delay: 160ms;
}

.hero-slide-active [data-anim='title'] {
    transition-delay: 280ms;
}

.hero-slide-active [data-anim='subtitle'] {
    transition-delay: 420ms;
}

.hero-slide-active [data-anim='tags'] {
    transition-delay: 560ms;
}

.hero-slide-inactive [data-anim='poster'] {
    transition-delay: 0ms;
}

.hero-slide-inactive [data-anim='badge'] {
    transition-delay: 40ms;
}

.hero-slide-inactive [data-anim='title'] {
    transition-delay: 80ms;
}

.hero-slide-inactive [data-anim='subtitle'] {
    transition-delay: 120ms;
}

.hero-slide-inactive [data-anim='tags'] {
    transition-delay: 160ms;
}
</style>
